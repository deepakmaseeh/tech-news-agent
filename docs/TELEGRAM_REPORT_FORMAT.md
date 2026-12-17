# Telegram consolidated report format

## Delivery rules

- One briefing per reporting window (dedupe key by date + hours + language).
- Split only when HTML exceeds ~3900 characters, at section boundaries.
- Part headers: `Part N/M`.
- HTML `parse_mode` with escaped dynamic text.
- No ordinary per-article messages.

## Structure

1. Header (date IST, coverage, article/event/source counts)
2. Top Developments
3. AI and Model Releases
4. Software and Developer Tools
5. Hardware / Infrastructure
6. Research and Emerging Technology
7. Cybersecurity
8. India Technology
9. Additional Developments
10. Watchlist
11. Sources and Research Notes

## Commands

| Command | Behavior |
|---------|----------|
| `/report` | Queue generate + deliver |
| `/report force` | Bypass same-day dedupe |
| `/latest` | Re-send last stored report |
| `/collect` | Queue all source fetches |
| `/settings` | Show schedule and flags |
