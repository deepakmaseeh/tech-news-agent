# Configuration

Copy `.env.example` to `.env`.

## Required

- `TELEGRAM_BOT_TOKEN`
- `TELEGRAM_ALLOWED_USER_ID`

## Local AI

- `OLLAMA_BASE_URL` — must be loopback
- `OLLAMA_MODEL`

## Scheduling

- `TIMEZONE` (default `Asia/Kolkata`)
- `DAILY_BRIEFING_HOUR` / `DAILY_BRIEFING_MINUTE` (default **21:00**)
- Weekly keys remain available for weekly consolidated reports

## Report controls

- `REPORT_COVERAGE_HOURS` (default 24)
- `REPORT_MAX_MAIN_STORIES` / `REPORT_MAX_SECONDARY_STORIES`
- `ENABLE_TECHNICAL_ANALYSIS`
- `COLLECT_BEFORE_REPORT_TIMEOUT_MS`
- `CRITICAL_SECURITY_ALERTS_ENABLED` (**default false**)

Never commit `.env`.
