# Game Auto Claimer — server edition 0.1.3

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
