# News pipeline

## Stages

1. **Collection** — `fetch_source` jobs pull enabled RSS/Atom feeds with timeouts, robots checks, and SSRF protections.
2. **Normalization** — canonical URLs, cleaned titles/summaries, content hashes, image URLs.
3. **Deduplication** — unique `canonical_url`; updates on content hash change; multi-source links via `article_sources`.
4. **Event clustering** — title similarity (Jaccard ≥ 0.42) groups related coverage into `events`.
5. **Summaries** — local Ollama writes cached `summary_en` / `summary_hi` (no Telegram send).
6. **Ranking** — transparent scores for technical significance, novelty, impact, credibility, corroboration, urgency.
7. **Report generation** — `generate_report` builds one HTML briefing.
8. **Delivery** — `deliver_report` sends one (or few split) Telegram message(s). Delivery recorded in `telegram_deliveries`.

## What is not sent to Telegram

- Individual articles during collection
- Ordinary “breaking” product announcements
- `/latest` article cards (replaced by last consolidated report)

## Optional bypass

`CRITICAL_SECURITY_ALERTS_ENABLED=true` allows critical cybersecurity items to escalate outside the digest. **Default: false.**

## Manual controls

- `/collect` — queue all enabled sources
- `/report` — generate + deliver consolidated briefing
- `/latest` — re-show last stored briefing
- `/settings` — show schedule and flags
