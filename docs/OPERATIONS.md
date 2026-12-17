# Operations

## Start (when you are ready to run live)

```powershell
npm install
Copy-Item .env.example .env   # if needed
# fill Telegram token + user id
npm run db:check
npm run dev
```

## Daily flow

1. Sources poll on `POLL_INTERVAL_MINUTES`.
2. Articles cluster into events; summaries generate in background.
3. At **21:00 IST** (default), `generate_report` → `deliver_report`.
4. Use `/latest` to re-read the last briefing.

## Manual

- `/collect` then wait for `/jobs` to settle, then `/report`
- `/source disable <id>` for broken feeds
- `/retry <job-id>` for dead-letter jobs

## Troubleshooting

| Symptom | Action |
|---------|--------|
| No Telegram news | Expected during collection — wait for report or `/report` |
| Empty report | Check `/sources`, article counts in `/status` |
| Ollama errors | Collection continues; summaries/analysis pending |
| Instance lock | Stop other `npm run dev` / delete stale `data/application.lock` if process dead |
| Duplicate report | Same-day dedupe — use `/report force` |
