# Local Technology Intelligence Agent

A local-first, single-user technology news and research assistant. It collects technology RSS/Atom feeds, stores articles and event history in SQLite, uses a local Ollama model for bilingual English/Hindi research, and communicates through a Telegram bot using outbound long polling.

## Product scope

- **Coverage:** AI/LLMs, software engineering, hardware/infrastructure, cybersecurity, technical research and India-related technology.
- **Languages:** English and Hindi. Original article text is retained; summaries and answers can be English, Hindi or both.
- **Delivery:** **consolidated Telegram briefings** (default 21:00 IST), on-demand research, and manual `/report`. Ordinary per-article Telegram news spam is disabled. Critical-security alerts are optional and off by default.
- **Local-first:** SQLite and model inference run on this computer. No cloud LLM, hosted database, webhook, public endpoint or paid API is required.
- **External services:** Telegram and public news sources still require internet access. Telegram messages pass through Telegram's infrastructure.

## Important limitations

This is an integrated first-release application with collection, storage, retrieval, Telegram commands, local-model research, event grouping, topic tagging, bilingual alerts, briefings, source discovery from a site's advertised RSS/Atom links, backups and maintenance. It does **not** guarantee exhaustive internet coverage. Source feeds can change, disappear, block requests or publish late. The seed registry includes 25 candidate feeds across official AI/software/hardware sources, research, cybersecurity, independent reporting and Hindi/India technology publishers. Every feed is validated on first fetch; remove or replace any source that fails or violates its access terms.

The source-discovery command inspects a supplied public homepage for advertised RSS/Atom links. It is not a search engine and does not crawl the entire web. YouTube and Reddit connectors are not enabled in this release because their APIs, quotas and terms need separate credentials and review.

The initial event clustering and importance scoring are deterministic heuristics. They are conservative starting points, not verified semantic event resolution. The local model is used for grounded Q&A, briefings and claim extraction. Claim extraction is an aid; extracted claims remain `reported`/`unassessed`, not verified facts.

## Requirements

- Windows 10/11 (recommended first deployment) or WSL2. Keep the project, database and `node_modules` in one filesystem. Do not run two copies of the bot against the same database/token.
- Node.js 26 LTS or newer. Node.js 26 is the pinned target for this release.
- Ollama installed locally.
- A Telegram bot token from [@BotFather](https://t.me/BotFather).
- Your numeric Telegram user ID.
- Internet access for Telegram and news collection.

## Quick start (Windows PowerShell)

```powershell
# 1. Extract this project and enter its folder
cd local-technology-intelligence-agent

# 2. Install dependencies
npm install
# Keep the generated package-lock.json; use npm ci for later clean installs.

# 3. Configure secrets/settings
Copy-Item .env.example .env
notepad .env

# Required in .env:
# TELEGRAM_BOT_TOKEN=your_bot_token
# TELEGRAM_ALLOWED_USER_ID=your_numeric_telegram_user_id

# 4. Send /start to your bot, then obtain your numeric Telegram ID
.\get-telegram-id.ps1
# Put the returned ID in TELEGRAM_ALLOWED_USER_ID in .env

# 5. Pull / use a local instruct model (example)
ollama pull qwen3:4b-instruct-2507-q4_K_M

# 6. Verify database, FTS5 and Ollama
npm run db:check

# 7. Start in development mode
npm run dev
```

For production-style execution:

```powershell
npm run build
npm start
```

Keep the application running to collect news and receive Telegram requests. If the laptop is off, collection and inference stop. On restart, the scheduler reconciles due sources and queues missed briefings according to the persisted schedule keys. Telegram only retains unreceived updates for a limited period; very old messages sent while the laptop is offline cannot be guaranteed to arrive.

## Telegram commands

- `/start` — initialize the private bot
- `/help` — command list
- `/status` — SQLite, source, job and Ollama health
- `/latest` — latest collected articles
- `/briefing` — queue a daily-style briefing now
- `/ask <question>` — answer from collected articles and cite stored source URLs
- `/research <question>` — deeper evidence-grounded question
- `/compare <A> vs <B>` — compare collected coverage
- `/timeline <topic>` — browse matching historical articles
- `/trends` — topic collection volume over the last seven days
- `/topics` — monitored topics
- `/sources` — source registry and health
- `/source enable|disable <id>` — enable or disable a source
- `/retry <job-id>` — retry a dead-letter job
- `/addsource name | https://feed-url | en/hi | category` — add an RSS/Atom source
- `/discover https://homepage` — inspect a public page for advertised RSS/Atom links
- `/jobs` — queue state and failed jobs
- `/language english|hindi|both` — response language

Unrecognized private text is treated as a research question. Only the configured Telegram user ID in private chat is authorized.

## Configuration

See `.env.example`. Important settings:

- `OLLAMA_MODEL`: initially `qwen3.5:2b`; test `qwen3.5:4b` separately before switching.
- `APP_LANGUAGE`: `english`, `hindi` or `both` (conversation preference is stored per Telegram chat).
- `TIMEZONE`: default `Asia/Kolkata`.
- Daily briefing defaults to 08:00 Asia/Kolkata time.
- Weekly briefing defaults to Monday 08:30 Asia/Kolkata time.
- Important alerts are generated after collection when a high-importance keyword rule matches; review and tune the rule to control false positives.
- Source polling intervals are configured per source in SQLite.
- No cloud inference provider is implemented; all model calls go to the configured loopback Ollama endpoint.

## Data and privacy

- SQLite database: `data/agent.db`
- Backups: `backups/`
- Benchmark outputs: `logs/` (runtime logs are printed to the console)
- `.env` contains the bot token and must never be committed.
- The model endpoint defaults to `127.0.0.1`; do not expose Ollama to the public internet.
- External article text is treated as untrusted data. The model has no shell, filesystem or arbitrary tool execution capability.
- The fetcher restricts protocols, redirects, private/special-use IP ranges, response sizes and request duration; article-page extraction checks and caches publisher robots.txt rules. For a hardened multi-user or arbitrary-URL deployment, add connection-level DNS pinning and a dedicated egress proxy before exposing URL fetching to untrusted users. This application is intentionally single-user and only allows the configured admin to add sources.

## Data model

SQLite stores sources, fetch runs, articles, article versions, article-source provenance, topics, article-topic links, events, event-article links, event-topic links, claims, claim evidence, durable jobs, job attempts, Telegram inbox updates and polling offset, conversations, messages, research sessions, research sources, memory items, audit events and FTS5 full-text search.

FTS5 is maintained by SQLite triggers. Run `npm run db:check` to inspect the actual SQLite runtime version, FTS5 table presence, quick integrity check and Ollama availability.

## Reliability and operations

- Queue jobs are persisted and idempotency-keyed. Expired worker leases are recovered; retries use bounded exponential backoff and eventually move to dead-letter status.
- The custom Telegram long-poll loop writes each update and the next polling offset in one SQLite transaction before command handlers execute. If persistence fails, the offset does not advance. Failed/interrupted updates remain in the local inbox for bounded replay. Update IDs and research/job idempotency keys prevent duplicate side effects.
- Source fetches use ETag/Last-Modified conditional requests, bounded redirects, timeouts and response-size limits.
- Daily database backups use SQLite's online backup API; seven daily copies are retained.
- Full extracted article text, article versions, conversation messages, research sessions and completed/dead-letter jobs expire after 90 days; article metadata, feed summaries, event history, claim excerpts and provenance remain available. Fetch-run logs are retained for 180 days.
- WAL checkpointing, quick checks and retention cleanup run during maintenance.
- Do not manually copy the live `.db` file while it is being written. Use the generated backup or SQLite's backup API.
- The current implementation uses short synchronous `better-sqlite3` calls in the single Node process. If measured query latency starts blocking Telegram handling, move DB access into a worker thread in a later performance pass.

## Known first-release limitations / next hardening work

1. Verify each seed feed's current endpoint, terms and update behaviour from your network; disable failed or low-quality feeds.
2. Test the actual Telegram polling/DB-failure path on the target machine. The custom poller persists updates and offsets transactionally, but a production acceptance test must verify behaviour under forced crashes.
3. Improve event clustering with a curated evaluation set before trusting automatic merges; current merges are reversible through the underlying event/article relationships but do not yet have an admin merge-review UI.
4. The `importance` heuristic is intentionally simple; tune it against false-positive/false-negative examples before treating all alerts as breaking news.
5. Add explicit source-specific retention controls and a user-facing backup/restore command before long-term use.
6. Hindi generation quality depends on the selected local model. Review technical terminology, names, numbers and Devanagari output on a fixed evaluation set.
7. Source discovery currently finds advertised RSS/Atom links on a supplied homepage. Broad discovery across the web requires a separate search index/API or manually curated directories.
8. YouTube, Reddit and additional APIs are future connectors, not silently scraped sources.

## Development and tests

```powershell
npm run typecheck
npm test
npm run db:check
```

See `BUILD_STATUS.md` for what has and has not been validated in the authoring environment. Before relying on it daily, test: unauthorized Telegram account, duplicate updates, feed 304 responses, invalid redirects, source timeout, model unavailable, malformed model output, application termination during a job, restart recovery and backup restore.

## License

Private personal project scaffold. Add a license only if you intend to distribute it.
