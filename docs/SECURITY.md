# Security model

## Trust zones

- Trusted: local application code, `.env`, local database and the configured Telegram user ID.
- Untrusted: Telegram message content, RSS entries, article HTML, redirect targets and all model output.

## Controls

- Private Telegram chats only; exact numeric user-ID allowlist.
- Local single-instance lock prevents two copies polling the same bot token/database.
- Bot token is read from `.env`; `.env` is gitignored.
- Ollama URL must resolve to loopback in configuration.
- HTTP and HTTPS only; URL credentials are rejected.
- Localhost, private, link-local, multicast, documentation and special-use IP ranges are blocked after DNS lookup.
- Redirects are manual and each destination is revalidated.
- Article-page extraction checks robots.txt and caches the policy before fetching article HTML.
- Request timeout, response-size limit and bounded redirects.
- No shell, arbitrary file, browser or tool execution exposed to the model.
- Parameterized SQL and bounded text/payload sizes.
- Source additions are admin-only.

## Residual risks

The current fetcher validates DNS results before using Node's global fetch, but it does not pin the resolved IP into the socket connection. A sophisticated DNS-rebinding scenario is therefore not fully eliminated. The application is single-user and source additions are restricted to the admin, which limits exposure. Before accepting untrusted users or arbitrary URL submissions, implement a connection-level DNS-pinned dispatcher/egress proxy and test SSRF cases.

The Telegram bot token and local database are sensitive. Do not commit `.env`, publish the database, expose Ollama, or share backups without considering their contents. Telegram messages are processed by Telegram's cloud service; this application is local-first, not fully offline or end-to-end private from Telegram.
