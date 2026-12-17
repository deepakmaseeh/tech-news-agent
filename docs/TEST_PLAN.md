# Acceptance and regression test plan

## Local installation

- Confirm Node.js >=22 and npm.
- Install dependencies on the target Windows machine.
- Run `npm run typecheck`, `npm test`, `npm run db:check`.
- Verify SQLite runtime >=3.51.3 and FTS5.
- Verify Ollama is reachable on loopback and configured model is installed.

## Collection

- Valid RSS 2.0 and Atom feed parse.
- HTTP 304 updates last-fetch time without duplicate articles.
- Redirect to private IP is rejected.
- DNS resolving to private/special-use IP is rejected.
- Redirect loops and >4 redirects are rejected.
- Timeout and oversized body fail with bounded retry.
- Same URL/same content is ignored.
- Same URL/changed content creates a version and updates FTS.
- Feed with little content invokes article extraction for no more than four entries.
- Source failure increments failure count and backs off.

## Telegram

- Authorized private user can use commands.
- Unauthorized user and group chats cannot access research.
- Duplicate update IDs do not create duplicate research sessions/jobs.
- Pending inbox updates replay after process restart.
- Force a crash after inbox persistence and verify replay.
- Force database write failure and verify the update is not marked processed.
- Confirm the bot uses long polling and no inbound local port is opened.

## AI and evidence

- Ollama unavailable: feed collection continues; AI jobs retry and become diagnosable.
- Bilingual response contains English and Hindi sections when `both` is selected.
- Invalid or absent citation references are rejected/stripped; no made-up URLs are emitted.
- Model malformed JSON does not corrupt the database.
- Claim extraction remains labelled reported/unassessed.
- Compare factual support and Hindi technical terminology against a manually reviewed test set.

## Queue and recovery

- Stop during fetch and verify retry/recovery.
- Stop during AI generation and verify lease recovery after restart.
- Duplicate job enqueue returns the same idempotent job.
- Retry dead-letter job using `/retry`.
- Confirm fetch workers do not run AI jobs and AI worker serializes inference.

## Storage and backups

- Verify FTS5 triggers on insert/update/delete.
- Verify daily backup is readable.
- Restore a backup into a separate test path and run `PRAGMA integrity_check` and `foreign_key_check`.
- Verify article text expires after 90 days while metadata, summaries and claim provenance remain.
- Verify conversation messages and Telegram inbox cleanup policies.

## Operational quality gates

- No unauthorized access.
- No duplicate article side effects on retries.
- All material generated claims have valid source references or are explicitly labelled uncertain.
- Daily/weekly digest is generated once per job and stored idempotently.
- Source failure is visible in `/sources` and `/status`.
