# Security policy

SecretDrop limits how many times the server can release an encrypted message
before it expires. The default is once. The browser keeps the plaintext and
the decryption key out of the request. Please report failures of these controls.

## Reporting a vulnerability

Open a [private security advisory](https://github.com/Ulzuhan/secretdrop/security/advisories/new)
on this repository. That channel stays private until we publish it together.

Please do not open a public issue for anything exploitable.

**What to expect:** an acknowledgement within 72 hours, an assessment within
7 days, and a fix or a written explanation of why there is not going to be one.
You will be credited in the advisory unless you would rather not be. There is no
bounty.

## What it is, in security terms

- **The encryption happens in the browser.** AES-256-GCM under a random 256-bit
  key from Web Crypto. The server receives the ciphertext, the IV and the
  metadata — never the plaintext, never the key.
- **The key travels in the URL fragment**, which browsers do not send to
  servers. Treat the entire link as confidential. The viewer validates the
  canonical 32-byte encoding locally and waits for an explicit reveal before
  removing the fragment from the current history entry and requesting data.
  Previously copied URLs can still contain the key.
- **The public ciphertext request** omits credentials and the referrer even
  for a signed-in reader. This applies to the consuming fetch only. Opening a
  page in a browser can still send its normal site cookies.
- **Reading consumes.** Fetching ciphertext spends a view even if delivery
  fails or a well-formed key turns out to belong to another message.
- **One explicit reveal per attempt.** A random per-click identifier lets the
  server refuse transport replays without sending the ciphertext again. Only
  per-record hashes are stored. Spent records retain the final proof until
  cleanup. Revoked records retain none. The legacy consuming GET has no such
  identifier and remains available for older clients. Avoid retries at proxies.
  Do not log the reveal header or complete URLs.
- **Creation retries** require an authenticated session and a signed, single-ID
  permission valid for 15 minutes. Its signature binds the account, ID and
  deadline. Keep the header out of logs. The tab keeps the recovery key in
  memory. The server reuses the existing record without resetting its limits.
- **The last view burns before it is served.** A tombstone without ciphertext is
  persisted first. The usage record is eligible for deletion after seven days.
- **The account dashboard** lists link metadata for the authenticated OIDC
  subject. Requests carry a session-bound marker to detect an account change
  in another tab. The preview never fetches ciphertext. Optional aliases are
  explicit, tab-local labels. Avoid putting private data in them.
- **The draft preview** reads only the selected, in-memory draft. New format
  tags and credential fields travel inside the ciphertext. Typed data is
  displayed as inert text. Input length can still be inferred from size.
- **Hiding is a screen control.** The current reading stays in memory until
  it is closed. The timer cannot erase clipboard data or stop screenshots.
  Copy and native sharing are explicit actions. The complete link, including
  the key, may be retained by the OS or the application chosen by the sender.
- **Revocation is final.** The owner can block future reads. The store serializes
  revocation and consumption, preserves the actual counter and removes the
  encrypted payload before confirming. An earlier read may still be delivered.
  Spent and revoked records share the same seven-day retention.
- **Expiry blocks access immediately.** Cleanup runs at startup and once per
  minute. Disk errors and downtime can delay file removal.
- **One process per store.** Locks, quotas and rate limits are process-local;
  two writers over the same directory break the guarantees above.
- **Creating needs an account, reading does not.** That asymmetry is the design,
  not an oversight: whoever receives the link should not have to register to open it.
- **Sessions are signed cookies**, 12 hours by default and clamped to 1–24.
  Back-channel logout from the provider records a revocation; without that
  notification, removing access upstream is bounded by the cookie's expiry.

## In scope

- Reading a secret twice, or reading one without the fragment key.
- Any path where the plaintext or the key reaches the server, a log or a third party.
- Listing, reading or deleting another account's secrets.
- Resurrecting a consumed, revoked or expired secret, or defeating the tombstone.
- Forging or replaying a session; bypassing the origin check, the quota or the
  rate limits.
- Anything that makes the viewer render attacker-controlled markup or script.

## Out of scope

- Scanner output with no working exploit, or missing headers with no shown impact.
- Volumetric denial of service. A way *around* a documented limit is in scope;
  sending more traffic than a host can take is not.
- Misconfiguration of your own deployment, unless an unsafe default here causes it.
- Sharing a link with the wrong person. The link is the secret; we cannot fix that end.

## What it does not claim

Encryption protects what is stored. It does not protect a compromised browser,
and it does not protect you from a server that serves hostile JavaScript — which
is why the origin you type matters and why there is no third-party script on the
page. Copies already made by recipients remain outside the service's control.
Restoring a data directory can revive spent links or revoked sessions. The
[deployment guide](DEPLOYMENT.md) describes how to exclude message records
from backups, preserve session revocations and use current data for rollback.

## Supply chain

Dependencies are pinned by `go.mod`, `go.sum` and `package-lock.json`; Renovate
opens grouped updates weekly and security updates immediately. Every GitHub
Action is pinned by commit SHA. The image is built with signed provenance —
attested to this repository, workflow and commit, and verified in the same run —
carries an SBOM, and every published digest is scanned with Trivy for fixable
critical and high CVEs. A red run is not deployed.
