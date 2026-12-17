# Testing

```powershell
npm run typecheck
npm test
npm run build
```

## Notes

- Unit tests must not open the live SQLite instance lock or send Telegram messages.
- Do not run `npm run dev` during automated CI-style verification if another instance holds `data/application.lock`.
- Mock external network in integration tests; live feed checks are manual via `/sources`.
