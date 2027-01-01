# Rollback pair and deployment lane

## Previous release

CI tests every candidate against the **previous published release**: the highest `v0.9.x`
tag not newer than `package.json` that is not the commit under test. For a tag build that is
the tag just below; for a pull request or `main` it is the latest release. The KaiCorp CD host
promotes releases one at a time and in order, so this is the release it will be running when it
reaches the candidate.

`scripts/rollback-baseline.py` resolves the tag, its commit, its successful `docker.yml` run and
attempt, and the index digest GHCR serves. Before building anything it verifies:

- that the run is the exact successful publication of that tag and commit;
- that the attestation was signed by that run on a GitHub-hosted runner for that exact digest.

The same digest becomes the OCI `io.kaicorp.secretdrop.rollback-image` label and the previous half
of the previous → candidate → previous return test, on both architectures. The test uses one
synthetic store and one writer at a time. It never resurrects delivered secrets,
consumed views, tombstones or revocations.

To pin an exact pair by hand instead, commit a reviewed `release/rollback.json` with `version`,
`digest`, `source`, `run`, `attempt` and `store_contract`. It overrides the resolution and is
verified the same way.

Both selection methods require **0.9.22 or later**, the first release that supports
per-session checks with Account. Keep the same private socket and OIDC client on return.

## Deployment lane

`release/deploy.json` tells the KaiCorp CD host how to treat a release:

- `{"deploy": "auto"}`: patch and minor releases are promoted automatically after their CI.
- `{"deploy": "manual", "reason": "..."}`: the host waits for an operator cutover. Use it for
  anything the return test cannot prove safe, such as a store format change, identity or
  configuration changes, or a new mount.

CI refuses `auto` when the candidate's `io.kaicorp.secretdrop.store-contract` differs from the
previous release's. Major versions are always manual on the host.

Node 0.7.3 remains a separate exact-digest regression test (amd64). Publishing still tests and scans one
OCI artifact, signs it and promotes that same index after all gates; only tag pushes can publish.
