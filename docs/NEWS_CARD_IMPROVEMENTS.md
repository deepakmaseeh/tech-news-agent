# News card UX improvements — implementation brief

Give this document to ChatGPT (or another coding agent) so it can implement Telegram news cards that do not look like raw Markdown dumps.

## Goal

Replace plain-text article lists and alerts with polished Telegram “news cards”:

- HTML-formatted captions (not Markdown `**` / `#`)
- Optional article image via `sendPhoto`
- Link preview when no image is available
- Short bilingual summaries (English + Hindi) respecting `/language`
- Inline buttons: Open article, Research this story
- Deduplicated / clustered when multiple sources cover the same event

Do **not** invent facts. Summaries must come from collected article text. Keep product names, model IDs, and APIs in their original Latin form inside Hindi text.

## Current behavior (what to change)

| Area | Today | Target |
|------|--------|--------|
| `/latest` | Numbered plain text, URL only | One card per article (max 5), HTML + image/preview |
| Breaking alerts | Plain text via `sendMessage`, link previews **disabled** | Photo card or HTML + preview, badge only if importance ≥ 4 |
| Images | Not stored (`articles` has no `image_url`) | Capture and store HTTPS image URLs |
| Translation | Only research/briefings/alerts via language preference | Cached `summary_en` / `summary_hi` on articles for cards |
| Link previews | Explicitly disabled in `worker.ts` / `telegram.ts` | Enable when no photo; disable when sending a photo |

Key files:

- `src/telegram.ts` — `/latest` and command replies
- `src/worker.ts` — `sendLong` disables link previews; breaking alerts
- `src/fetcher.ts` — RSS/article ingest (add image extraction)
- `src/research.ts` — bilingual generation helpers
- `src/schema.sql` — article columns
- `src/db.ts` — migrations / schema apply if any

## Phase 1 — Card formatter + `/latest` (ship first)

1. Add `src/news-card.ts` (or similar) with helpers:
   - `escapeHtml(text)`
   - `formatRelativeTime(iso, timezone)` using `Asia/Kolkata` from config
   - `buildArticleCardCaption(article, language)` returning HTML string under Telegram caption limits (~1024 for photos; keep text cards under ~900 chars)
   - Caption shape:

     ```
     <b>Title</b>
     <i>Source · 2h ago · Topic</i>

     EN: short summary…
     हिंदी: छोटा सारांश…

     Optional: <b>Breaking</b> only when importance ≥ 4
     ```

2. Respect conversation language (`english` | `hindi` | `both`):
   - english → EN block only
   - hindi → HI block only
   - both → EN then HI, each 2–3 lines max

3. Change `/latest` to send **up to 5 individual cards** (not one mega-message).
4. For each card:
   - If `image_url` present and valid → `sendPhoto` + HTML caption + inline keyboard
   - Else → `sendMessage` with `parse_mode: 'HTML'` and **link preview enabled** for `canonical_url`
5. Inline keyboard:
   - `Open` — URL button to `canonical_url`
   - `Research` — callback that queues research on that article title/URL (reuse existing research job pattern)

6. Keep admin/status commands as plain text unless easy to leave unchanged.

## Phase 2 — Images in the database

1. Extend `articles` with nullable `image_url TEXT` (migration-safe: `ALTER TABLE` or schema bump consistent with how this project applies SQL).
2. In `fetcher.ts`, extract image candidates from:
   - RSS `enclosure` / `media:content` / `media:thumbnail`
   - item `image` / itunes image if present
   - When fetching article HTML, `og:image` / `twitter:image`
3. Normalize to absolute HTTPS URL; reject data URIs, relative-only failures, and obvious icons (optional: skip URLs containing `favicon`, `logo`, `sprite` when a better candidate exists).
4. Store the best candidate on insert/update.

## Phase 3 — Cached bilingual summaries

1. Add nullable `summary_en TEXT` and `summary_hi TEXT` on `articles` (or a side table if preferred).
2. Add a background job (e.g. `summarize_article`) after successful fetch for new/high-importance articles:
   - Input: title + existing summary/content slice
   - Output: short EN and HI summaries (no new facts)
3. Card caption prefers `summary_en` / `summary_hi`; fall back to truncated RSS `summary` / title only if AI summaries missing.
4. Do not block `/latest` on Ollama — show fallback text if summaries not ready yet.

## Phase 4 — Dedup and alert polish

1. When articles share `event_id`, prefer **one card** with “N sources” line instead of N near-duplicates in `/latest`.
2. Breaking alerts: use the same card builder; keep “source-reported, not verified” wording for importance ≥ 4 only.
3. Rate-limit: avoid blasting dozens of photos on first collection wave (e.g. max N photos per digest cycle).

## Telegram API notes

- Use grammY: `ctx.replyWithPhoto`, `ctx.reply`, `bot.api.sendPhoto`, `InlineKeyboard`.
- `parse_mode: 'HTML'` — escape `<`, `>`, `&` in all dynamic fields.
- Photo captions max ~1024 characters; truncate summaries cleanly.
- Callback data must stay short (Telegram 64-byte limit); use `research:{articleId}` style IDs.

## Security / quality constraints

- Never commit `.env` or tokens.
- Treat article HTML/RSS as untrusted; strip tags before putting into prompts or captions.
- Only HTTPS image URLs; no SSRF to private IPs (reuse patterns in `url-utils.ts` if applicable).
- Do not weaken Telegram allowlist (`TELEGRAM_ALLOWED_USER_ID`).
- Keep existing tests green; add unit tests for `escapeHtml` and caption length truncation.

## Acceptance checklist

- [ ] `/latest` sends individual HTML cards (not a Markdown-looking dump)
- [ ] Link preview works when no image; photo used when `image_url` exists
- [ ] Open + Research buttons work for the allowed user
- [ ] Language preference changes which summary languages appear
- [ ] Images extracted for at least some RSS feeds that publish enclosures/og:image
- [ ] `npm run typecheck`, `npm test`, and `npm run build` pass
- [ ] No secrets in the commit

## Suggested ChatGPT starter prompt

```text
Clone/open this repo and implement docs/NEWS_CARD_IMPROVEMENTS.md Phase 1 first,
then Phase 2–3. Follow existing TypeScript/grammY patterns. Do not commit .env.
After changes: run npm run typecheck, npm test, npm run build. Commit with a clear
message and push to the same branch.
```
