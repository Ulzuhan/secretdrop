#!/usr/bin/env python3
"""Rollback pair: the previous published release, verified against its exact successful signed run.

By default the previous release is resolved from GitHub: the highest `v0.9.x` tag not newer than
package.json that is not this commit. That is the release the KaiCorp CD host is running when it
reaches this candidate, because it promotes releases one at a time and in order. A reviewed
`release/rollback.json` still overrides the resolution when an exact pair must be pinned by hand.
Either way the run, tag, source and signed digest are verified before anything is built.
"""
import argparse
import json
from pathlib import Path
import re
import subprocess
import sys
from urllib.request import Request, urlopen

REPO = "Ulzuhan/secretdrop"
IMAGE = "ghcr.io/ulzuhan/secretdrop"
ROOT = Path(__file__).resolve().parents[1]
CONFIG = ROOT / "release/rollback.json"
POLICY = ROOT / "release/deploy.json"
SERIES = r"0\.9"  # releases of the same series; leaving it is a deliberate, reviewed change
CONTRACT = "secretdrop-meta-v1"
WORKFLOW = ".github/workflows/docker.yml"


class Refused(RuntimeError):
    pass


def baseline(path=CONFIG):
    data = resolve() if path == CONFIG and not path.exists() else reviewed(path)
    # Earlier releases cannot check a browser session with Account.
    if version(data["version"]) < version("0.9.22"):
        raise Refused("Account session checks require rollback to 0.9.22 or later")
    return data


def reviewed(path):
    data = json.loads(path.read_text())
    if (set(data) != {"version", "digest", "source", "run", "attempt", "store_contract"}
            or not re.fullmatch(r"0\.9\.\d+", data.get("version", ""))
            or not re.fullmatch(r"sha256:[a-f0-9]{64}", data.get("digest", ""))
            or not re.fullmatch(r"[a-f0-9]{40}", data.get("source", ""))
            or type(data.get("run")) is not int or data["run"] < 1
            or type(data.get("attempt")) is not int or data["attempt"] < 1
            or data.get("store_contract") != CONTRACT):
        raise Refused("exact reviewed 0.9.x rollback release required")
    return data


def image(path=CONFIG):
    return IMAGE + "@" + baseline(path)["digest"]


def version(text):
    match = re.fullmatch(r"v?(\d+)\.(\d+)\.(\d+)", text or "")
    if not match:
        raise Refused("not a release version: " + str(text))
    return tuple(int(part) for part in match.groups())


def current_version():
    value = json.loads((ROOT / "package.json").read_text()).get("version", "")
    if not re.fullmatch(SERIES + r"\.\d+", value):
        raise Refused("package.json must hold a 0.9.x version")
    return value


def head():
    result = subprocess.run(["git", "-C", str(ROOT), "rev-parse", "HEAD"], capture_output=True, text=True, timeout=30)
    if result.returncode or not re.fullmatch(r"[a-f0-9]{40}", result.stdout.strip()):
        raise Refused("cannot read the commit under test")
    return result.stdout.strip()


def registry_digest(tag):
    """Index digest that GHCR serves for X.Y.Z. The signed-subject check in verify() re-proves it."""
    name = IMAGE.split("/", 1)[1]
    with urlopen(f"https://ghcr.io/token?service=ghcr.io&scope=repository:{name}:pull", timeout=30) as response:
        token = json.loads(response.read(65536))["token"]
    request = Request(f"https://ghcr.io/v2/{name}/manifests/{tag[1:]}", method="HEAD", headers={
        "Authorization": "Bearer " + token,
        "Accept": "application/vnd.oci.image.index.v1+json, application/vnd.docker.distribution.manifest.list.v2+json"})
    with urlopen(request, timeout=30) as response:
        digest = response.headers.get("Docker-Content-Digest", "")
    if not re.fullmatch(r"sha256:[a-f0-9]{64}", digest):
        raise Refused("registry did not return an index digest for " + tag)
    return digest


# The registry and build attestations retain the original source revisions.
# Pin both the current Git object and the original successful run. Only the
# Git comparison uses the new revision. Verification always uses the original.
_HISTORICAL = {
    ("v0.1.0", "bbb08b44d1501dd58373c5d1d860d13ba90c2d28"): (
        33124783576, "ee5bed32332fb632c2fef1ff10018e0adf37aec5c5710b24c2f0a055df29a1cb",
    ),
    ("v0.1.1", "d970095a4734ce86ee8d96538a9102adeeb296ca"): (
        33129130799, "2f5cb809051a719fbc4aaea3c6969abe9aa4e55a1a9b1daccbda1085c1543a3a",
    ),
    ("v0.2.0", "37cf6bff3ac6d067ef4a1056a83207b1e3cdaaad"): (
        33137735669, "cd41b8e7820d752164963de3a64e5115f713c007ebfb02fbea61c4f34ce3a9b4",
    ),
    ("v0.3.0", "7452ba4d485033b13307dce0b147dc363866e4ed"): (
        33219092674, "d4107dca34b0e02f175b69423c20b9eaf7b1de2d508eb3ebbe58a127eadf3afb",
    ),
    ("v0.4.0", "3ef6f4a1419b5331a653fb1eded0d61caebd0563"): (
        33220254380, "1b0f3e72a343c2268cb62cbb6a41aa8ecef1b586f03901a9e43e6b33ffc7189f",
    ),
    ("v0.5.0", "49ec325ac5fbda40a069b7b167dcca8abbae3b39"): (
        33230113541, "980165d55a1059cd63c228a04da2852e78ede0aecce4b73ecf4ec58934c76adb",
    ),
    ("v0.6.0", "20be57c0fd212ca80a4e1ddee1d93f5049833143"): (
        33275847026, "cdd76dea09019a4ca16420014d6447c051fb004a173ff6cc6fa765c9fb4556b2",
    ),
    ("v0.6.1", "6d4a3f4cb68bb432b2cc723792c67b0d41fc91c8"): (
        33276367845, "27343b66b634467520ad8e9a89d09f210673ef59d96d0b53f5e2cd69434e5e40",
    ),
    ("v0.7.0", "bdc3af55320946e7e308aff027ac38372d109ffa"): (
        33279472210, "504058cf8747b23208087cc626711eba7946c8e740bccfc0c1cd32c4b0f6a304",
    ),
    ("v0.7.1", "9410951ce51b29d3c11cdd5ad9047ffe027ae340"): (
        33335788791, "55a9d6c693e6ec6b64728fa5c75f2a8529176b39ef4afa356b9680952d58dba2",
    ),
    ("v0.7.2", "f6bfbfee8ae25bf7d69141cb4bb3906850c07d55"): (
        33590049549, "fad535364bd98a044e28012fb827e96788fdcb0c1cc9263b8dca280222dbc9af",
    ),
    ("v0.7.3", "773a310caac1688b59db57c7c6262249853778f7"): (
        33913157191, "8154040af81ce7322e4d124b9c3310d31e9b84e5d3e402b81eac85e2fc94458c",
    ),
    ("v0.8.0", "ddaa97955f3ea7388c2292ff5498ab99c5333e38"): (
        34061011892, "847091d1ca9db6a5382e43e05ef166e8015080e106e1c71d34cb71a4567f84b7",
    ),
    ("v0.9.0", "deb503a788a2d28fe3b222515e06dc12456980b7"): (
        34615112906, "af1d971b51f8887294d57236c3d21022d1c0d6da4315f7dab55873fb116dfd42",
    ),
    ("v0.9.1", "9cfe85052f47eda53bab50797486c9fc60a178ab"): (
        34618887641, "7bd8b277157ac1cdd4b6a4a6e8a7bcbc760a279b1e6c78491430c21c1f37401d",
    ),
    ("v0.9.2", "ca156bb8d2ef510eeabe648e9cdcb59c26fec682"): (
        37239730845, "48438ff5d63abaa3c6f552a4a7e68bb998e542657fed4d6cbc00706d6498fdf7",
    ),
    ("v0.9.3", "d15cf83f2fa3e379bf57d14933a3e070fda9065d"): (
        45533242612, "5e35de4f599365ee3a4d013b000ab69055ea5484d9529e5ac22164b63a180026",
    ),
    ("v0.9.4", "356eebb9e883d66c7fafc09866f01d2345996313"): (
        46013891177, "e545f015a0bd04b78d0aff3a0ee7c8c1680b7fbe70bf2809635374762baa70a8",
    ),
    ("v0.9.5", "f92fa7c436ab30778049b10c59614f0733388bd5"): (
        47243666229, "215d9e5ddf494f1f224971572022efbcd256559b8e7d387724fb002086292ebd",
    ),
    ("v0.9.6", "e07940b9ba4a7aa5e2f903bffb659dafafd5c199"): (
        47582270959, "94b4af9cd0e07d24ee6ea297f7c506e9725c2606f53c55c8d74aed9962abe827",
    ),
    ("v0.9.7", "81edc597c25ead6945f9f58995a320c2ccb4e77a"): (
        47981133086, "ade5211870884fc4227cb510a8aabbd8e327f27d358c3bf69330b178ae5f4e36",
    ),
}


def _published_source(tag, current, runs):
    import hashlib

    pinned = _HISTORICAL.get((tag, current))
    if pinned is None:
        return current
    run_id, expected = pinned
    for run in runs:
        original = run.get("head_sha", "")
        if (run.get("id") == run_id and run.get("path") == WORKFLOW
                and run.get("event") == "push" and run.get("head_branch") == tag
                and run.get("status") == "completed" and run.get("conclusion") == "success"
                and (run.get("head_repository") or {}).get("full_name") == REPO
                and isinstance(original, str) and re.fullmatch(r"[0-9a-f]{40}", original)
                and hashlib.sha256(original.encode()).hexdigest() == expected):
            return original
    raise Refused("the original release record does not match the pinned source for " + tag)


def resolve():
    """Highest v0.9.x tag <= package.json that is not this commit, with its successful publication run."""
    wanted, here = version(current_version()), head()
    tags = command("gh", "api", f"repos/{REPO}/tags?per_page=100")
    if not isinstance(tags, list) or len(tags) >= 100:
        raise Refused("unexpected tag listing")
    eligible = [(version(t["name"]), t["name"], t["commit"]["sha"]) for t in tags
                if re.fullmatch(r"v" + SERIES + r"\.\d+", t.get("name", ""))
                and version(t["name"]) <= wanted and t.get("commit", {}).get("sha") != here]
    if not eligible:
        raise Refused("no previous 0.9.x release to return to")
    _, tag, source = max(eligible)
    runs = command("gh", "api", f"repos/{REPO}/actions/workflows/docker.yml/runs"
                   f"?event=push&branch={tag}&status=success&per_page=20").get("workflow_runs", [])
    source = _published_source(tag, source, runs)
    runs = [r for r in runs if r.get("head_sha") == source and r.get("path") == WORKFLOW]
    if not runs:
        raise Refused("no successful publication of " + tag)
    run = max(runs, key=lambda r: r["id"])
    return {"version": tag[1:], "digest": registry_digest(tag), "source": source, "run": run["id"],
            "attempt": run["run_attempt"], "store_contract": CONTRACT}


def policy(baseline_contract, candidate_contract, path=POLICY):
    """release/deploy.json decides the CD lane; a changed store contract can never be automatic."""
    data = json.loads(path.read_text())
    if not isinstance(data, dict) or data.get("deploy") not in ("auto", "manual") or set(data) - {"deploy", "reason"}:
        raise Refused("release/deploy.json must be {\"deploy\": \"auto\"} or manual with a reason")
    if data["deploy"] == "manual" and not (isinstance(data.get("reason"), str) and 0 < len(data["reason"]) <= 300):
        raise Refused("a manual release must explain why in release/deploy.json")
    if baseline_contract != candidate_contract and data["deploy"] != "manual":
        raise Refused(f"store contract {baseline_contract} -> {candidate_contract} requires deploy: manual")
    return data["deploy"]


def command(*args):
    result = subprocess.run(args, capture_output=True, text=True, timeout=180)
    if result.returncode:
        raise Refused(f"{args[0]} {args[1]} failed")
    return json.loads(result.stdout)


def verify(data):
    record = command("gh", "api", f"repos/{REPO}/actions/runs/{data['run']}")
    if (record.get("id") != data["run"] or record.get("run_attempt") != data["attempt"]
            or record.get("status") != "completed" or record.get("conclusion") != "success"
            or record.get("event") != "push" or record.get("path") != ".github/workflows/docker.yml"
            or record.get("head_branch") != "v" + data["version"] or record.get("head_sha") != data["source"]
            or record.get("repository", {}).get("full_name") != REPO
            or record.get("head_repository", {}).get("full_name") != REPO):
        raise Refused("rollback run/source/tag/attempt is not the reviewed successful release")
    verified = command("gh", "attestation", "verify", "oci://" + IMAGE + "@" + data["digest"],
                       "--repo", REPO, "--signer-workflow", REPO + "/.github/workflows/docker.yml",
                       "--source-digest", data["source"], "--source-ref", "refs/tags/v" + data["version"],
                       "--deny-self-hosted-runners", "--format", "json")
    uri = f"https://github.com/{REPO}/actions/runs/{data['run']}/attempts/{data['attempt']}"
    for entry in verified:
        result = entry.get("verificationResult", {})
        certificate = result.get("signature", {}).get("certificate", {})
        if certificate.get("runInvocationURI") == uri and any(
                s.get("name") == IMAGE and s.get("digest", {}).get("sha256") == data["digest"].split(":")[1]
                for s in result.get("statement", {}).get("subject", [])):
            return
    raise Refused("rollback signed by another run/attempt")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=("image", "verify", "policy"))
    parser.add_argument("--baseline-contract")
    parser.add_argument("--candidate-contract")
    parser.add_argument("--json", action="store_true", help="print image and version of the same resolution")
    args = parser.parse_args()
    if args.action == "policy":
        print(policy(args.baseline_contract, args.candidate_contract))
        return
    data = baseline()
    if args.action == "verify":
        verify(data)
    ref = IMAGE + "@" + data["digest"]
    print(json.dumps({"image": ref, "version": data["version"]}) if args.json else ref)


if __name__ == "__main__":
    try:
        main()
    except (Refused, OSError, ValueError, TypeError, KeyError, subprocess.TimeoutExpired) as error:
        print(str(error) if isinstance(error, Refused) else type(error).__name__, file=sys.stderr)
        sys.exit(1)
