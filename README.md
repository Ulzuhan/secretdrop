# SecretDrop

Share a secret once. Encrypted in the browser, with a Go backend and a React interface. Self-hosted.

[![CI](https://github.com/Ulzuhan/secretdrop/actions/workflows/ci.yml/badge.svg)](https://github.com/Ulzuhan/secretdrop/actions/workflows/ci.yml)
[![Container image](https://github.com/Ulzuhan/secretdrop/actions/workflows/docker.yml/badge.svg)](https://github.com/Ulzuhan/secretdrop/pkgs/container/secretdrop)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

![The workspace right after creating a secret: the encrypted link, ready to share](assets/screenshot.jpg)

Passwords, API keys and one-off credentials do not belong in chat history. SecretDrop turns them into a link with an expiry and a view budget — one view by default. Creating and listing secrets requires an OIDC account; recipients only need the link.

## How it works

1. The browser encrypts with AES-256-GCM and a random 256-bit key using Web Crypto.
2. Go receives ciphertext, IV and metadata. The key stays in the URL fragment: `/v/<id>#<key>`, which browsers do not send in HTTP requests.
3. The recipient’s browser checks the fragment format locally. Choosing **Reveal secret** removes the fragment from the current history entry and requests the ciphertext. That request consumes a view even if delivery or decryption later fails.
4. On the last permitted view, the server persists a tombstone without ciphertext before returning the encrypted payload. A second reader cannot reuse that view.

There are no third-party analytics or database services. Encryption protects stored content, not a compromised browser or a server that delivers malicious JavaScript. Treat the **full link** as a secret; do not paste it into logs or support tickets.

## Sending and reading

**New secret** opens on Message. Select Password to generate a random value,
Credentials to send a username and password together with an optional service,
or Code to retain indentation and line breaks. Each tab holds a separate draft
in memory. Only the selected draft is encrypted. **Recipient preview** shows
that draft locally before you create the link. On narrow screens, use the Send
and Receive tabs to switch between the editor and the preview.

Choose a view limit and expiry, then create the link. Copy it or explicitly
choose the device’s share sheet when supported. The full URL includes the key.
If the browser blocks copying, select the value manually. After creation, the
preview shows only the sealed screen. Opening the link in another tab does
not consume a view until you select **Reveal secret**.

A recipient can copy each credential separately, expand a message or wrap
lines of code. Passwords and credentials hide after 30 seconds by default.
Messages and code start with the timer off. All four formats hide when the tab
becomes hidden. Redisplaying the open content costs no extra view. Closing
the final view removes the current display permanently. The server counts
the read before it sends the response, so a network failure can cost a view.

If delivery stops, the viewer never retries automatically. It distinguishes
a confirmed read from an unknown outcome. When it knows the last view was
used, **Copy request** copies a short request for a new link. The request
contains no message, address or key. Reloading the tab or going back keeps
the notice without requesting another view.

## My secrets

Sign in to check remaining views and expiry, filter active and closed links,
or search by ID or alias. The dashboard preview uses this metadata alone.
It cannot reveal a message or spend a view. Save the full link when you
create it. Closing the result discards the key and the dashboard cannot
reconstruct the link.

An optional alias helps identify a link in the current tab. Use a neutral
label. The browser keeps it in session storage where available and clears it
on sign-out. Aliases never go to SecretDrop or to the recipient.

Use **Revoke link** to cancel remaining views. Once confirmed, this action
cannot be undone. A read that completed first still counts. Revocation cannot
erase copies a recipient already obtained.

## Architecture

| Part | Implementation |
|---|---|
| HTTP, OIDC and storage | Go standard library, `cmd/secretdrop` and `internal/` |
| Interface | React 19 + TypeScript in `src/`, built with Vite; hand-written CSS and self-hosted fonts |
| Encryption | One shared `src/lib/crypto.ts`, executed in the browser |
| Production | One Go binary with embedded assets; **no Node.js runtime** |
| Build and tests | Node.js/npm for frontend tooling and test fixtures |

The Next.js backend is no longer maintained in this tree. Historical source remains in Git; the pinned 0.7.3 image remains a compatibility fixture, not a second implementation to build. [How the port happened](docs/MIGRACION-GO-0.8.0.md) records what it delivered and what it proved.

## Run locally

Requires Go 1.27.4 and Node.js 22 or newer.

```bash
npm ci
npm run dev
# http://127.0.0.1:13461
```

This builds React and Go, then runs the binary with an isolated `.local/data` store. It is **not** a hot-reload server: restart after source changes. Local HTTP explicitly disables Secure cookies; production keeps them enabled by default. If no session key is exported, the dev script generates an ephemeral one: restarting invalidates those local sessions. Direct binary and container launches require a configured key.

Configure OIDC in the process environment to sign in. See [.env.example](.env.example); Go does **not** automatically load `.env` or `.env.local`. For a trusted local `.env`, export it before starting:

```bash
set -a
. ./.env
set +a
npm run dev
```

Register `http://127.0.0.1:13461/api/auth/callback` with your provider for local testing. Without OIDC, public pages render but creating secrets is unavailable.

## Deploy

```bash
cp .env.example .env
# Set the session signing key and OIDC configuration; protect this file.
docker compose up -d --build
```

Compose binds to `127.0.0.1:3461`. Put a trusted TLS proxy in front and run **one instance per store**: locks, quotas and rate limits are process-local. The image runs as UID 10001 with a persistent `/data` volume. See [deployment and rollback](DEPLOYMENT.md) before exposing it.

On `SIGTERM` the process stops accepting and drains in-flight requests for up to
15 s before exiting. Give it that margin — the bundled Compose file declares
`stop_grace_period: 20s`, because Docker's default kills at 10 s — or a delivery
can be cut off mid-response after the secret has already been spent.

## Configuration

| Variable | Purpose / default |
|---|---|
| `SECRETDROP_SESSION_SECRET` | Session HMAC key; generate with `openssl rand -hex 32`. |
| `SECRETDROP_OIDC_CLIENT_ID` / `SECRETDROP_OIDC_CLIENT_SECRET` | Provider credentials. |
| `SECRETDROP_OIDC_ISSUER` | Discovery URL base; endpoint paths come from the provider. |
| `SECRETDROP_OIDC_REDIRECT_URI` | Registered callback URL. |
| `SECRETDROP_OIDC_INTERNAL_BASE` | Optional server-side provider origin; defaults to the issuer origin. |
| `SECRETDROP_ENROLL_URL` / `SECRETDROP_ACCOUNT_URL` | Optional enrolment and account-management links. |
| `SECRETDROP_SESSION_TTL_HOURS` | Default 12 h, clamped to 1–24 h. |
| `SECRETDROP_OIDC_TIMEOUT_MS` | Default 10000 ms, clamped to 1000–60000 ms. |
| `SECRETDROP_STORE_DIR` | Default `.secretdrop-store`; image uses `/data`, dev script uses `.local/data`. |
| `SECRETDROP_MAX_STORE_BYTES` | Storage quota, default 100 MiB. |
| `SECRETDROP_MAX_ACTIVE_SECRETS` | Record quota, default 1000; retained tombstones also count. |
| `SECRETDROP_PUBLIC_HOST` | Canonical host for origin checks and public metadata. Only the configured KaiCorp host displays its hosted backup notice. |
| `SECRETDROP_INSECURE_COOKIES` | Set to `1` **only for local HTTP**; secure by default. |
| `KAICORP_FOOTER_LINKS` | Set to `on` to show sibling-service links. |
| `HOSTNAME` / `PORT` | Bind address and port. Dev binds loopback; image uses port 3461. |

## Contracts that matter

- View budget: 1–10, default 1. Expiry: 1–168 hours, default 24.
- Opening the viewer, reloading it or navigating back does not request the ciphertext. A missing, truncated or malformed key blocks the reveal action. A different well-formed key can only be detected during decryption.
- The viewer sends one explicit `POST /api/secrets/{id}/reveal` per activation, without cookies or referrer. Each activation uses a fresh 16-byte random `X-SecretDrop-Reveal` value encoded as unpadded base64url. It is independent of the link key. A recognized replay returns 409 with no message. The original GET is still available to older clients. HEAD and marked browser prefetches do not count.
- The optional `readProofs` field records truncated hashes of the record ID and random attempts in the same atomic write as the counter, up to ten per active link. Closure keeps only the last proof until the tombstone is removed. Revocation clears the proofs. They never appear in the dashboard or API. Older clients and records require no migration.
- An offline device keeps the original link until the reader decides to reveal. Delivery times out after 20 seconds. A lost response can cost a read. Never retry a read automatically or restore a spent view.
- Keep the original link for any further reads. Once you leave the message, the viewer clears the text. Reopen the original link and choose **Reveal secret** for another read, if available.
- If creation loses its confirmation, use the retry button in the same tab within 15 minutes of starting the attempt. The browser reuses its encryption key and the original encrypted request. Leaving or reloading the page discards that recovery information. Editing the draft starts a separate creation.
- The last view burns before delivery. A failed response can therefore spend a view; delivery is not an acknowledgement protocol.
- New reads stop at the expiry timestamp. A sweep runs before startup completes and every minute while the process is running. An expired message can also be removed on access, by authenticated cleanup or when reclaiming quota. Failed deletions are retried.
- A spent or manually revoked link retains its usage record for seven days after closure, until cleanup. This record contains no ciphertext or IV. Expiry alone creates no such record.
- The original `GET /api/secrets` lists live links only. The dashboard also shows the account's retained closure records. Neither list contains ciphertext, another account's identifiers or link keys. The index is rebuilt before serving requests.
- OIDC back-channel logout persists session revocations for 25 hours. Startup and the minute sweep remove obsolete entries. If the registry is invalid, authenticated operations pause until it is repaired. Public links still work. Removing a provider permission without a valid notification does not immediately invalidate an issued cookie; its expiry remains the fallback bound.
- A restart does not truncate a delivery: the server drains in-flight requests before exiting, provided the runtime allows the stop budget above.
- Exclude messages from backups and pre-deployment snapshots. The only eligible store file is `revocaciones.json`, which contains session revocations. Keep the current store when rolling back code. If the volume is lost, active links are lost too. Follow the [recovery procedure](DEPLOYMENT.md#datos-copias-y-recuperación) before accepting new traffic.

[CONTRATOS.md](CONTRATOS.md) records the compatibility and security contracts.

## Verify changes

```bash
npm run lint
npm run typecheck
npm test                         # build, JS unit, Go race, HTTP, logout, restart
npx playwright install chromium
npm run test:navegador            # HTTPS + synthetic OIDC provider
npm run test:compatibilidad       # pinned Node image → Go → pinned Node image
```

Browser tests also run against the final container in CI. Fixtures use temporary stores, synthetic identities and loopback ports; no production account is needed. Docker is required for compatibility and image tests. See [CONTRIBUTING.md](CONTRIBUTING.md) for the image check and tool requirements.

## License

[MIT](LICENSE).

## Optional checks with KaiCorp Account

Set `SECRETDROP_ACCOUNT_SESSION_SOCKET` to the absolute path of this
tool's private `check.sock`. Configure OIDC with the registered client UUID
and mount only the `secretdrop` channel directory read-only. Leave this
variable unset on standalone installations.

The first activation requires signing in again with Account. Subsequent
private requests check the exact provider session. If Account is temporarily
unavailable, retry later. Revocation does not erase previously downloaded
data or cancel work already authorized.
