# Game Auto Claimer — server edition 0.1.1

Independent GPL-3.0 server edition of the original project, not the original extension. The original source remains unchanged.

Prototype: authenticated dashboard, SQLite, scheduled Epic public offer discovery (Italy), persistent individual store browser profiles, on-demand noVNC. No automatic claims yet. Browser sessions are not checked automatically. CAPTCHA and 2FA are manual. No payments.

## Local build
From server/ create .env with ADMIN_PASSWORD (at least 16 random characters, keep private), then docker compose up -d --build. Open http://localhost:18083 locally or via SSH tunnel. For remote use require HTTPS reverse proxy with WebSocket upgrades and preservation of Host and Authorization. Never publish VNC ports or expose unencrypted Basic authentication. Keep the data volume private; it contains authenticated browser profiles. Only one remote desktop at a time. Stop browser after login. Chromium sandbox must be supported by host/container; do not disable it to work around startup failures. The container runs as non-root. Browser/profile persistence and remote authentication still require integration validation.

## Tests
Node 22: npm test from server/. CI builds the image. No automatic redemption until adapters and real-account integration tests are implemented.

## 0.1.1
Install Debian chromium-sandbox explicitly, initialize X11 socket directory as root, log child process errors, and use an absolute noVNC WebSocket path. Host sandbox compatibility still requires runtime verification.
