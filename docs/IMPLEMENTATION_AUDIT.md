# Implementation Audit — Tech News Agent Architecture Upgrade

## Original architecture

Local-first TypeScript agent: RSS ingestion (`fetcher.ts`) → SQLite (`schema.sql` / `db.ts`) → job queue (`worker.ts`) → Ollama summaries/research → Telegram long-polling (`telegram.ts`) with scheduled digests (`scheduler.ts`).

News cards (`news-card.ts`) sent HTML cards for `/latest` and **per-article `breaking_alert` jobs** after each source fetch when `importance >= 4`.

## Problems discovered

| Severity | Issue | Impact |
|----------|--------|--------|
| Critical | Per-article Telegram alerts (`breaking_alert`) during collection | Floods chat; violates consolidated-briefing goal |
| High | `/latest` sends up to 5 individual article cards | Not a consolidated intelligence product |
| High | No persisted report runs / delivery history | Duplicate digests possible; no “last report” retrieval |
| High | Daily briefing default 08:00, not 21:00 IST | Misaligned with requested schedule |
| Medium | Weak source credibility metadata | Official blogs treated similarly to press |
| Medium | Clustering is title Jaccard ≥ 0.42 only | Misses/merges incorrectly in edge cases |
| Medium | Mistral feed and some sources fail without health UX | Silent degradation |
| Medium | Summaries generated per article without report-centric pipeline | Wasted inference; no staged report generation |
| Low | Limited documentation of pipeline stages | Hard to operate |

## Retained functionality

- Allowlisted private Telegram bot access
- SSRF / URL validation (`url-utils.ts`)
- SQLite FTS5 search, jobs with idempotency keys
- Ollama local inference
- Source enable/disable, discover, research `/ask`
- Article image extraction and bilingual summary fields
- Instance lock and WAL settings

## Implemented fixes (this upgrade)

1. Disabled ordinary per-article Telegram delivery; critical-security alerts optional (default off).
2. Added collection runs, report runs, delivery history, source credibility fields, event analysis fields (migration v3).
3. Added ranking, consolidated report builder, safe HTML multi-part delivery.
4. Default daily report schedule **21:00 Asia/Kolkata**.
5. Commands: `/report`, `/collect`; `/latest` returns last consolidated report.
6. Pipeline jobs: `generate_report`, `deliver_report`, `process_pipeline`.
7. Tests for ranking, report splitting, no-per-article delivery invariant, clustering helpers.
8. Documentation set under `docs/`.

## Remaining limitations

- Full LLM technical analysis for every event is gated by importance and Ollama availability.
- Additional press sources only added when official feeds validate.
- Deterministic clustering remains primary; LLM clustering used only as optional assist for ambiguous pairs (not required for report generation).
