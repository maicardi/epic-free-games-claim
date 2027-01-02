# Game Auto Claimer — server edition 0.2.2

Independent GPL-3.0 server edition of the original project, not the original extension. The original source remains unchanged.

Prototype: authenticated dashboard, SQLite, scheduled Epic public offer discovery (Italy), persistent individual store browser profiles, on-demand noVNC. No automatic claims yet. Browser sessions are not checked automatically. CAPTCHA and 2FA are manual. No payments.

## Local build
From server/ download the Playwright seccomp profile with `curl -fL https://raw.githubusercontent.com/microsoft/playwright/main/utils/docker/seccomp_profile.json -o seccomp_profile.json` (review before use), then create .env with ADMIN_PASSWORD (at least 16 random characters, keep private), then docker compose up -d --build. Open http://localhost:18083 locally or via SSH tunnel. For remote use require HTTPS reverse proxy with WebSocket upgrades and preservation of Host and Authorization. Never publish VNC ports or expose unencrypted Basic authentication. Keep the data volume private; it contains authenticated browser profiles. Only one remote desktop at a time. Stop browser after login. Chromium sandbox must be supported by host/container; do not disable it to work around startup failures. The container runs as non-root. Browser/profile persistence and remote authentication still require integration validation.

## Tests
Node 22: npm test from server/. CI builds the image. No automatic redemption until adapters and real-account integration tests are implemented.

## 0.1.1
Install Debian chromium-sandbox explicitly, initialize X11 socket directory as root, log child process errors, and use an absolute noVNC WebSocket path. Host sandbox compatibility still requires runtime verification.

## 0.1.2
Restore the working noVNC path `remote-ws`. Stop Chromium before the display and wait for child exits. Keep a stable container hostname and a 30-second shutdown grace period in Compose. A profile lock is never removed automatically: if a crash leaves a stale lock, stop every container sharing the volume before removing the three Singleton entries. Keep the existing tested seccomp profile when upgrading. Do not mount the same profile volume into multiple running containers.

## 0.1.3
Telegram settings, test message and persistent deduplication/retry queue for detected Epic offers, with game images when available. Token is stored in the private SQLite volume, not returned by the API; use HTTPS for administration. Confirmed-claim notifications and other store adapters are not active yet. Delivery is at-least-once on ambiguous network failures. No changes to existing Compose required.

## 0.2.0 — experimental automatic claims
Epic, Steam and GOG adapters reuse upstream code (see upstream/README.md). Enable each store and automatic claiming explicitly in the dashboard. Scheduled checks honor those settings; manual discovery does not claim. Browser automation connects via private loopback CDP to the existing sandboxed Chromium profile, and never handles CAPTCHA or consent automatically. Close manual noVNC sessions before scans; auto runs are exclusive and close the browser afterward. Epic requires a known zero-price active promotion and an unambiguous product CTA; checkout confirmation requires an explicit zero total and the upstream free-order label. Steam requires a -100% offer, a zero final price and the original free-license endpoint. GOG uses only its dedicated giveaway claim endpoint. Confirmations use a fresh ownership or giveaway-status check; ambiguous outcomes remain unconfirmed. Telegram reports discovered offers, confirmed claims and intervention/error states. Single profile/account per store; history is not account-scoped. Steam offers without dates are deduplicated by app ID. No live-account integration test has been performed; selectors can change and adapters fail closed. No Compose changes required; maintain sandbox and existing persistent volume.

## 0.2.1
Close Chromium via the loopback DevTools Browser.close command before terminating display processes; allow up to ten seconds for normal exit before signal fallback. Manual and automatic sessions share the same persistent profile and loopback-only debug configuration. Scans are deferred while manual browser sessions are open. Existing profile data is retained. Steam authentication persistence requires live validation; no cookie export or password handling is added.

## 0.2.2
Dashboard redesign with responsive aligned store table, light/dark theme, and separate persistent session verification timestamps. Opening the dashboard only reads SQLite; no browser is launched. Verify explicitly per store or close a manual session from the dashboard to inspect the existing browser before shutdown. Epic public offer discovery alone cannot verify authentication. Session state is last observed, not a live guarantee. The previous store-health session results are migrated where available.

## 0.2.3
Six local JSON dictionaries (Italian, English, French, German, Spanish, Portuguese). UI language defaults to browser preference, with English fallback, and persists per browser. Telegram language is independent and defaults to Italian for existing configurations. New notifications use the selected language; previously queued messages and historical raw diagnostic logs retain their original text. Unmapped technical diagnostics are shown verbatim. Last operation is persisted separately from session verification, including offer counts and claim outcomes. No Compose changes.

## 0.2.4
Read-only ownership checks before automatic claims; offer notifications include observed status (including owned). Prime and IndieGala adapters use upstream modules; Legacy consumes pending Prime codes with an explicitly configured email. Codes are stored in the private SQLite volume and revealed only through the authenticated dashboard, never Telegram or logs. Prime collection is not proof of ownership in an external library; only Amazon Games App direct entitlement is counted as a confirmed Prime claim. External GOG and Windows codes are shown for manual redemption; Legacy codes can be redeemed automatically. Account linking remains manual. IndieGala ownership before claim is unknown unless already recorded; no mutating request is sent for discovery. GOG ownership uses an explicit boolean from the giveaway status endpoint. Existing offer deduplication is preserved. New stores default disabled. Experimental, no live-account validation yet.

## 0.2.5
Fix missing-date translator shadowing. Manual scans and claims expose a task ID with live structured progress and final warning/error status, presented in a modal. Recent task logs are bounded and held in memory; persistent activity remains in SQLite. Remote login displays launch feedback and a direct noVNC link. No Compose changes.

## 0.2.6
Allow HTTPS offer links for IndieGala, regional Prime Gaming / Luna and Legacy Games domains in the dashboard. Retain the exact hostname allowlist and reject embedded credentials.

## 0.2.7
Independent Telegram summary enabled by default for scheduled cycles only, including zero-offer cycles. Counts derive from per-cycle observations and claim outcomes, not historical totals. Summaries use the persistent outbox and configured language. Next scan time is an estimate based on completion and current interval. Interrupted processes cannot produce a completed-cycle report. No Compose changes.

## 0.2.8
Fix missing Portuguese summary label. Stop Epic product navigation and claiming when a session verification or product inspection encounters a security challenge or sign-in requirement; leave manual verification to the user. Respect Docker shared-memory allocation when at least 128 MiB is available; retain fallback for smaller deployments. Log shared-memory mode and graceful browser shutdown outcome without cookies, tokens or page contents. This is a compatibility and diagnostics change, not a guarantee of acceptance by Cloudflare. No Compose changes.

## 0.2.9
Per-store browser profile reset with explicit confirmation, authenticated same-origin POST, strict store allowlist, busy/browser checks and rejection of symlinked or locked profiles. Resets session status only; preserves other profiles, settings, offers, history and activation codes. Microsoft/Fab reset controls are in the remote sessions section. A stale Chromium SingletonLock after an abnormal shutdown blocks reset conservatively. Tests cover isolation, missing profiles, path traversal and locks. No Compose changes.


## 0.2.10

Manual noVNC sessions run without CDP or Playwright. Closing a manual session terminates Chromium before the display and marks authentication unverified; use the explicit Verify action. Automatic sessions retain loopback CDP and existing security-challenge stop behavior. No Compose changes.


## 0.2.11

Manual browser shutdown requests Chromium Quit through the local X display, waits up to 15 seconds, then uses SIGTERM with another 15-second grace period before forced termination. Logs distinguish shutdown outcomes. Existing profiles and security challenge handling are unchanged. No Compose changes. Session persistence still requires live validation.
