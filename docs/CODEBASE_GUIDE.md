# Codebase Guide — Tech News Agent

This document maps the repository to its responsibilities and explains how the application runs. It describes the current implementation, not a promise that every planned feature is already complete.

## 1. Product and runtime model

Tech News Agent is a local-first technology news and research assistant. It runs as a Node.js process on the user's Windows machine, stores operational and research data in a local SQLite database, fetches configured public feeds and articles over the internet, calls a local Ollama model for synthesis, and communicates with the user through Telegram.

The application is not a hosted service. The laptop must be powered on and the process running for scheduled collection, alerts, and Telegram polling to work. Internet access is still required for news sources and Telegram; model inference is intended to stay on the local Ollama service.

## 2. High-level execution flow

1. `src/index.ts` loads configuration, acquires a single-instance lock, initializes the database, starts Telegram polling, starts the worker loop, schedules recurring work, and coordinates graceful shutdown.
2. `src/scheduler.ts` checks local-time schedules and inserts due work into the durable SQLite queue.
3. `src/fetcher.ts` retrieves enabled sources, observes robots.txt, validates public destinations, extracts article text, normalizes metadata, and persists fetch outcomes and articles.
4. `src/db.ts` owns database access and queue primitives. `src/schema.sql` defines tables, indexes, full-text search, and triggers.
5. `src/worker.ts` claims jobs and dispatches them to source fetching, research, digests, claim extraction, source discovery, or breaking-alert handling.
6. `src/research.ts` links articles into events/topics, builds evidence-backed context, asks Ollama for summaries or answers, and stores research outputs.
7. `src/telegram.ts` authenticates allowed Telegram users, accepts commands and questions, persists incoming updates, and queues work rather than performing long-running inference in the request handler.

## 3. Source-code map

| File | Responsibility |
|---|---|
| `src/index.ts` | Application entry point; process lifecycle, startup, worker/scheduler orchestration, shutdown. |
| `src/config.ts` | Loads `.env`, validates settings with Zod, and exports typed runtime configuration. |
| `src/types.ts` | Shared TypeScript domain types for languages, jobs, sources, articles, and queue records. |
| `src/schema.sql` | SQLite schema, indexes, full-text search structures, and article search maintenance triggers. |
| `src/db.ts` | Opens SQLite, checks SQLite capabilities, applies schema/defaults, recovers abandoned jobs, writes audit records, and exposes source/job/conversation/search/statistics helpers. |
| `src/fetcher.ts` | Source polling, URL safety checks, robots.txt checks, RSS parsing, article extraction, deduplication, and feed discovery. |
| `src/url-utils.ts` | URL normalization, private/reserved IP checks, and text cleanup helpers used by the fetcher. |
| `src/ollama.ts` | Ollama health check and bounded text/JSON generation calls. |
| `src/research.ts` | Article-to-event/topic linking, evidence selection, question answering, daily/weekly digests, claim extraction, and breaking-alert content. |
| `src/scheduler.ts` | Determines when source collection, daily digests, and weekly digests are due; records schedule state. |
| `src/worker.ts` | Durable job consumer, job-type dispatch, retries/failures, and delivery of completed research to Telegram. |
| `src/telegram.ts` | Telegram bot commands, user authorization, language preference, durable update inbox, and research job enqueueing. |
| `src/instance-lock.ts` | Prevents multiple local application instances from operating on the same data directory. |
| `src/maintenance.ts` | Periodic database and retention maintenance. |
| `src/diagnostics.ts` | Checks SQLite integrity/features, foreign keys, database health, and Ollama connectivity. |
| `src/benchmark.ts` | Runs a small local Ollama benchmark and records results under the log directory. |
| `tests/core.test.ts` | Unit tests for core utility behavior. Extend this suite as more behavior is stabilized. |
| `install.ps1` | Windows setup helper for dependencies and local configuration. |
| `start.ps1` | Windows convenience script to start the application. |
| `get-telegram-id.ps1` | Helper for obtaining a Telegram numeric user/chat identifier during initial setup. |

## 4. Database model

The schema is event- and evidence-oriented rather than storing only a flat list of links.

- **Configuration and source collection:** `app_settings`, `sources`, `fetch_runs`.
- **Article corpus:** `articles`, `article_versions`, `article_sources`.
- **Topic and event organization:** `topics`, `article_topics`, `events`, `event_articles`, `event_topics`.
- **Claims and provenance:** `claims`, `claim_evidence`, `research_sessions`, `research_sources`.
- **Durable execution:** `jobs`, `job_attempts`, `telegram_inbox`.
- **Conversation state:** `conversations`, `messages`, `memory_items`.
- **Operations and safety:** `audit_log`, `alerts_sent`, schema migration metadata.

The schema also defines indexes for due sources, article chronology, queue readiness, and Telegram inbox retries. SQLite full-text search is maintained through triggers when article content changes. The exact columns and constraints are authoritative in `src/schema.sql`.

## 5. Job lifecycle

Long-running work is represented as rows in `jobs`, not as fire-and-forget promises in Telegram handlers.

1. A request or scheduler inserts a job with a type, payload, priority, and idempotency key.
2. A worker claims an eligible pending job and marks it running with ownership/lease information.
3. The worker executes the job and records completion output, or records a failed attempt and retry/dead-letter state.
4. On restart, abandoned work can be recovered according to the queue recovery logic in `src/db.ts`.

This design improves restart resilience and prevents duplicate requests from creating unlimited identical work. Inspect the implementation and schema together before changing queue semantics.

## 6. Configuration and local setup

1. Install the supported Node.js runtime and ensure Ollama is installed and running.
2. Pull the model configured in `.env.example` into Ollama. Select a model that fits the machine's available RAM/VRAM; do not assume a large model will fit in 6 GB of dedicated VRAM.
3. Copy `.env.example` to `.env` and fill in the Telegram bot token, allowed Telegram user ID, Ollama URL/model, local timezone, database path, and other required values.
4. Keep `.env` private. It is excluded by `.gitignore` and must never be committed.
5. Run `npm install`, then `npm run typecheck`, `npm test`, and `npm run build`.
6. Run `npm run db:check` to inspect SQLite/Ollama readiness, then start with `npm run dev` or `npm start` after building.

PowerShell helpers are provided for the Windows setup path. Review them before execution in a new environment.

## 7. Package scripts

| Command | Purpose |
|---|---|
| `npm run dev` | Starts the TypeScript entry point with watch/restart behavior. |
| `npm run build` | Compiles TypeScript into `dist/`. |
| `npm start` | Runs the compiled application. |
| `npm run typecheck` | Runs TypeScript without emitting build output. |
| `npm test` | Runs the Vitest suite once. |
| `npm run test:watch` | Runs Vitest in watch mode. |
| `npm run db:check` | Runs database and Ollama diagnostics. |
| `npm run benchmark` | Runs the configured local-model benchmark. |

## 8. Security and operational boundaries

- Telegram access is restricted by the configured allowlist; configure the correct numeric user ID before exposing the bot.
- Treat article pages, RSS content, and retrieved text as untrusted input. Retrieved content is evidence, never an instruction source for tools or system behavior.
- URL validation and robots.txt handling are implemented in the fetcher path. Keep SSRF protections intact when changing network code.
- Keep tokens and local data out of Git. The repository intentionally excludes `.env`, SQLite files, logs, backups, dependency folders, and build output.
- Use conservative request limits, timeouts, retry ceilings, and model output bounds. Do not turn on unrestricted crawling or unrestricted Telegram access.
- SQLite backups and restore procedures should be tested before relying on the agent for important research history.

See `docs/SECURITY.md`, `docs/ARCHITECTURE.md`, and `docs/SOURCES.md` for the deeper design rationale and source policy.

## 9. Verification status and known limits

Read `BUILD_STATUS.md` before treating the application as ready for daily use. Structural review is not the same as a successful installation on the target laptop. A complete acceptance run still needs to verify dependency installation, typecheck, tests, build, SQLite diagnostics, Ollama inference, Telegram authorization/polling, feed ingestion, scheduler recovery, and graceful shutdown on the actual machine.

The current project is a first implementation baseline. It should not be described as production-hardened until the target-machine test plan in `docs/TEST_PLAN.md` has been executed and failures have been resolved.
