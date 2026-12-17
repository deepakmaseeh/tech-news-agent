# Architecture and component responsibilities

## Runtime topology

One local Node.js process owns the Telegram bot, scheduler, job workers and SQLite connection. The bot uses a custom grammY `getUpdates` long-poll loop over outbound HTTPS; each update and the next offset are committed to SQLite before processing. No inbound listener is opened. Three fetch workers run concurrently by default. One AI worker serializes all Ollama generation to avoid saturating the 6GB GPU.

## Data flow

1. Scheduler reads enabled sources whose `next_run_at` is due and enqueues idempotent `fetch_source` jobs.
2. Fetch workers claim jobs transactionally with leases.
3. Fetcher validates URL/protocol/DNS results, follows a bounded number of redirects, enforces timeouts and response-size limits, then parses RSS/Atom.
4. When a feed entry contains little text, Readability/jsdom attempts article extraction for at most four entries per feed run.
5. Article URLs are canonicalized; content fingerprints detect changes; article versions retain changes for the configured period.
6. Research processing groups similar recent titles into events and tags topics using deterministic aliases.
7. High-importance keyword matches enqueue bilingual alert jobs. The alert is explicitly labelled source-reported.
8. The AI worker handles research, digests, alerts and claim extraction using Ollama on loopback.
9. Answers and reports are stored with source IDs/URLs and session provenance.

## Worker lanes

- Fetch lane: `fetch_source`, configurable concurrency 1–8 (default 3).
- AI lane: `research`, `daily_digest`, `weekly_digest`, `extract_claims`, `breaking_alert`, `source_discovery`; one worker only.
- Jobs are idempotency-keyed and have bounded attempts, leases and dead-letter status.

## Persistence

SQLite is the source of truth. WAL mode, foreign keys, FULL synchronous mode, a busy timeout and FTS5 triggers are enabled. The bundled SQLite runtime is checked at startup and must be >=3.51.3. The project pins `better-sqlite3` 13.2.0; upstream documents SQLite 3.54.1 and FTS5 in its default bundled build. A custom local build is still checked at runtime.

## AI boundary

The model receives bounded article excerpts and user questions. It has no shell, filesystem, database or arbitrary HTTP tools. Its outputs are treated as untrusted: structured claims are parsed, and citations must resolve to the retrieved source set. Cloud inference is not implemented.

## Deliberate constraints

- No web dashboard in this Telegram-first release.
- No vector database; FTS5 is the retrieval baseline.
- No browser automation by default.
- No YouTube/Reddit connector in this release.
- No public multi-user access.
- No promise of complete internet coverage.
