# Build handoff and validation status

## Included in this source package

- Complete integrated TypeScript application source for the planned core phases.
- 25 candidate technology RSS/Atom sources (English and Hindi).
- Telegram custom long polling with transactional inbox + offset persistence and replay.
- SQLite schema, FTS5 triggers, article/source provenance, event/topic relationships, claims/evidence, jobs and memory.
- Three fetch workers by default and one serialized local-AI worker.
- RSS collection, conditional HTTP, bounded extraction, robots.txt checks, URL/IP filtering and content-size limits.
- Event grouping, topic activity trends, heuristic breaking alerts, bilingual Ollama summaries/Q&A/briefings.
- Daily/weekly scheduler, local backups, retention and diagnostics.
- PowerShell setup and Telegram ID helper scripts.
- Architecture, security, sources and acceptance-test documentation.

## Checks performed in the authoring environment

- SQLite schema executed successfully using the environment's Python SQLite 3.46.1.
- FTS5 insert/update/retention and integrity-check behaviour passed in that SQLite test.
- Foreign-key relationships, Telegram inbox/offset storage, article provenance and digest idempotency were exercised successfully.
- URL normalization and private/special-use IP helper tests passed.
- TypeScript source passed a structural compiler check with temporary declarations for external packages.

## Not yet verified

- `npm install`, full TypeScript type-check and Vitest execution against the actual npm packages could not be completed because package installation did not finish in the authoring environment.
- The target machine's bundled `better-sqlite3` SQLite version has not been measured. Startup enforces SQLite >=3.51.3 and will stop if the bundled runtime is older.
- Telegram token, numeric user ID, actual Telegram delivery and crash/replay behaviour have not been tested against the user's bot.
- The seed feeds have not all been live-fetched from the target network. Each is tested by the application on first collection; disable any failed source.
- Ollama model download, GPU offload, Hindi output quality and latency have not been benchmarked on the ASUS laptop.

## First-run verification gate

1. Install Node.js 26 LTS.
2. Run `npm install`; keep and commit the generated `package-lock.json` so later installs can use `npm ci`.
3. Configure `.env` and verify the Telegram numeric ID.
4. Run `ollama pull qwen3.5:2b`.
5. Run `npm run typecheck`, `npm test`, `npm run db:check` and `npm run benchmark`.
6. Start the app and complete the crash/recovery and feed validation tests in `docs/TEST_PLAN.md`.

This package is an integrated implementation handoff, not a claim that the app has already run on the user's laptop or passed production acceptance testing.
