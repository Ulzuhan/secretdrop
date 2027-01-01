# Changelog

## 0.9.23 — 2027-01-01

- Require a rollback release with Account session checks (0.9.22 or later) for both automatic selection and reviewed pins.
- Test reconnecting after Account restarts with one revoked device and one active device.

## 0.9.22 — 2026-12-30

- With the optional Account channel, private requests require a current, individually verified session. Sign in again after upgrading an older session.
- Checking access does not open a secret or consume a view. Public links keep their existing expiry and read limits.

## 0.9.21 — 2026-12-28

- Tell recipients when a broken connection consumed the final view. Reloading or going back keeps the notice without fetching the secret again. The recipient can copy a short request for a replacement link.
- Expire the final read receipt with the closed link and use the server's timestamp in the dashboard.
- Preserve existing session revocations on storage errors. Authenticated operations wait for a readable registry while public links remain available. Clean up expired session revocations at startup and every minute.

## 0.9.20 — 2026-12-27

- Keep the application menu usable on small screens and with a keyboard. Preserve language and appearance between products without rewriting secret links.

## 0.9.19 — 2026-12-23

- Update the shared application header to 0.2.2, including support for theme-specific links in the app switcher.

## 0.9.18 — 2026-12-21

- Add Games to the app switcher in all four languages.

## 0.9.17 — 2026-12-21

- Add OneLeft to the app switcher in all four languages.

## 0.9.16 — 2026-12-18

- Localize page titles, descriptions, social cards and error pages in English,
  Spanish, French and German. Keep private URLs out of share previews.
- Protect explicit reads against duplicate delivery after a connection failure.
  Preserve the key while offline and distinguish interrupted and unconfirmed
  deliveries. Never restore a spent read.
- Improve keyboard focus, timer announcements and touch controls. Load only
  the assets needed for each page and serve precompressed static bundles.

## 0.9.15 — 2026-12-18

- Compose passwords, credentials, code and messages with a local recipient
  preview. Switch language or theme without discarding the draft.
- Copy individual fields, expand the reader and hide an open view without
  using another one. The last view asks for confirmation before closing.
- Share a link through the device on request, with a manual selection option
  when clipboard access fails. The API and stored records stay compatible.

## 0.9.14 — 2026-12-18

- Manage active and closed links in My secrets. Search by ID or by an
  optional tab-local alias in English, Spanish, French and German.
- Preview what a recipient will see without spending a view. The dashboard
  cannot recover a message or a link key.
- Revoke remaining views without resetting the usage counter. Existing links,
  expiry rules and the seven-day retention period remain compatible.

## 0.9.13 — 2026-12-17

- Check the link key format before enabling Reveal secret. Navigating back
  or reloading after a read clears the message without requesting it again.
- Recover a lost creation confirmation in the same tab for up to 15 minutes.
  Retrying keeps the original expiry and read count without duplicating links.
- Add the new states in English, Spanish, French and German. Existing links,
  stored records and the original POST API remain compatible.

## 0.9.12 — 2026-12-17

- Stop new reads at the expiry timestamp. Sweep expired records at startup and
  every minute. Keep spent usage records without ciphertext or IV for seven
  days after the final read, until cleanup.
- Remove expired and spent links from the dashboard, including after the
  browser wakes or the local clock differs from server time.
- Explain read limits, automatic removal and hosted backup retention in
  English, Spanish, French and German. Existing link and store formats remain
  compatible. Keep the current data volume when changing versions.

## 0.9.11 — 2026-12-16

- Open the StatusDrop dashboard from the app switcher. Keep System status on
  the public board for visitors and signed-in users in all four languages.
- Pin the release builder to the patched Go 1.27.5 multi-platform image.

## 0.9.10 — 2026-12-15

- Remember the selected language and theme when opening KaiCorp Account and
  switching between hosted tools. Keep sign-in URLs and session handling
  unchanged.

## 0.9.9 — 2026-12-14

- Redesign the landing page, editor, active secrets list and reader in English,
  Spanish, French and German. Switching languages keeps drafts and links intact
  and does not consume an additional read.
- Show when a secret will disappear before creating the link. Check the UTF-8
  size including the AES-GCM authentication tag before submitting.
- Keep existing links, encryption, read counts, expiration times and storage
  format unchanged. No data migration is required.

## 0.9.8 — 2026-12-14

- Use the shared KaiCorp app switcher in four languages. Opening it preserves
  drafts and the missing-key guard on one-time links.

## 0.9.7 — 2026-12-08

Dependency updates that Renovate merged after CI passed. No change to
SecretDrop's own code, metadata format (`secretdrop-meta-v1`), API, sessions or runtime
configuration. `release/deploy.json` is `auto`.

- Update menores y parches de Actions (#36)
- Lock file maintenance (#37)

## 0.9.6 — 2026-12-06

- The KaiCorp app switcher and the footer list TripPanel (`trippanel.kaicorplabs.com`), after LinkUp, as the KaiCorp Labs home page does. Signed in, the switcher link carries `/?sso=1` like the other tools.
- `scripts/test-navegador.mjs` checks both links on the public page.
- Released by hand because the change reaches the image, which the automatic release counts as human. `release/deploy.json` stays `auto`.

No Go source, storage-format, API, runtime-configuration or data migration change.

## 0.9.5 — 2026-12-04

- Rebuild the runtime on the Alpine fixes for busybox (CVE-2026-140044) and OpenSSL (CVE-2026-107494, CVE-2026-124709); 0.9.4 carries the affected packages. CI now always rebuilds the runtime stage without cache, so `apk upgrade` is never reused from an older layer.
- Build the frontend with Node 26 and refresh compatible build/test dependencies (Vite 8.4.1, `@vitejs/plugin-react` 6.3.1, Playwright 1.65.2, PostCSS and js-yaml overrides).
- Test every candidate against the previous published release, resolved from the tags and its signed publication run. `release/deploy.json` declares the CD lane.

No Go source, storage-format, API, runtime-configuration or data migration change.

## 0.9.2 — 2026-10-04

- Publish only from version tags, promoting the exact OCI artifact that passed functional, browser, image, rollback and vulnerability checks.
- Verify signed release provenance against the source, tag and hosted publication run before promotion.
- Declare the existing store contract and the exact reviewed Go 0.9.1 rollback image; keep the historical Node compatibility regression.
- Document supervised adoption and image-only pull deployment with current-store rollback.

No storage-format, API, runtime-configuration or data migration change.

## 0.9.1 — 2026-09-11

- Wait for the shutdown drain before exiting. `Shutdown` ran in a goroutine while `main` returned as soon as the listener stopped accepting, so `SIGTERM` could kill the process with a response half written — and a one-view delivery that is cut short has already been spent.
- Declare `stop_grace_period: 20s` in the example Compose file: Docker's default 10 s kills the process before the 15 s drain can finish. Document the requirement for other runtimes.
- Add deterministic regressions for the drain and for its deadline.
- Fold the 0.8.0 migration notes into `docs/` as history, with each pending item resolved where it was actually closed.
- Correct the browser-suite description in CONTRATOS.md: its synthetic provider completes sign-in; signed back-channel notices are covered by the back-channel and compatibility suites.

No storage-format, API or production-configuration change.

## 0.9.0 — 2026-09-11

- Rebuild the interface from scratch: a new design system (hand-written CSS, self-hosted Inter, Instrument Serif and JetBrains Mono), a landing page with an animated secret lifecycle, a two-column workspace with live status of active secrets, and a viewer with distinct burned, expired, missing-key and error endings.
- Drop Tailwind and PostCSS; the Docker build no longer copies a PostCSS config.
- The share link is always shown in a selectable field; copying is a shortcut, and a denied clipboard says so.
- Retire the legacy Next.js backend and Dockerfile; React + Go is the only maintained application.
- Consolidate the active frontend into src/, preserving browser encryption unchanged.
- Replace Next navigation shims with ordinary links and server-provided viewer IDs.
- Keep HTTP, browser, restart and signed-logout checks; move backend unit coverage to Go.
- Pin compatibility to the published Node 0.7.3 image instead of rebuilding another backend.
- Align CI, local commands, README, deployment documentation and repository hygiene with Go.

No storage-format or production-configuration change. Node remains build/test tooling only.

## 0.8.0 — 2026-09-06

- Replace the production Node server with a Go backend and embedded React/Vite assets.
- Preserve ciphertext, millisecond timestamps, view counters, tombstones and session revocations across Node → Go → Node.
- Secure cookies by default, independently of NODE_ENV; retain an explicit local-HTTP opt-out.
- Correct logout validation and revocation ordering, cold-start listings and no-store responses for ciphertext.
- Add browser and image checks for styling, public assets, metadata, logout and denied clipboard access.

## 0.7.3 — 2026-09-04

- Release idle per-secret consume queues by comparing the promise actually
  stored in the map. Completed operations no longer retain a queue forever.
- Queue tails discard results and recover after rejection without deleting a
  later operation's queue.
- Add regression coverage for 1,000 unknown IDs, storage failures and recovery.
- Isolate unit-test storage in temporary directories, cleaned up after the run.

No configuration or data migration is needed. One-time consumption and
encryption semantics are unchanged.
