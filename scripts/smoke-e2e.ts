/**
 * End-to-end smoke test (fresh DB assumed).
 * Fetches a few sources, builds a consolidated report, delivers once to Telegram.
 * Does not leave a long-running bot process.
 */
import { seedDefaults, db, listSources, getStats, addAudit } from '../src/db.js';
import { fetchSource } from '../src/fetcher.js';
import { processUnlinkedArticles } from '../src/research.js';
import { generateAndStoreReport, markReportDelivered } from '../src/report.js';
import { deliverHtmlReport } from '../src/telegram-delivery.js';
import { Bot } from 'grammy';
import { config } from '../src/config.js';

async function main() {
  seedDefaults();
  const sources = listSources().filter((s) => s.enabled).slice(0, 6);
  console.log(`[smoke] fetching ${sources.length} sources…`);
  let ok = 0;
  let fail = 0;
  let added = 0;
  for (const source of sources) {
    try {
      const result = await fetchSource(source);
      ok += 1;
      added += Number((result as { added?: number })?.added ?? 0);
      console.log(`[smoke] OK #${source.id} ${source.name} added=${(result as any)?.added ?? '?'}`);
    } catch (error) {
      fail += 1;
      console.warn(`[smoke] FAIL #${source.id} ${source.name}:`, error instanceof Error ? error.message : error);
    }
  }
  processUnlinkedArticles(80);
  const stats = getStats();
  console.log('[smoke] stats', stats, { fetchOk: ok, fetchFail: fail, addedApprox: added });

  if (stats.articles < 1) {
    throw new Error('Smoke failed: no articles collected from sample sources');
  }

  console.log('[smoke] generating consolidated report…');
  const report = await generateAndStoreReport({
    hours: 168,
    language: 'both',
    trigger: 'smoke_e2e',
    force: true,
  });
  console.log(`[smoke] report #${report.reportId} deduped=${report.deduped} length=${report.html.length}`);

  const bot = new Bot(config.TELEGRAM_BOT_TOKEN);
  const delivery = await deliverHtmlReport(bot, config.TELEGRAM_ALLOWED_USER_ID, report.html);
  markReportDelivered(report.reportId, delivery.parts, config.TELEGRAM_ALLOWED_USER_ID);
  addAudit('smoke_e2e_completed', { reportId: report.reportId, parts: delivery.parts, articles: stats.articles });
  console.log(`[smoke] delivered ${delivery.parts} Telegram part(s). Check @techsentryai_bot chat.`);

  try {
    db.close();
  } catch {}
}

main().catch((error) => {
  console.error('[smoke] failed', error);
  try {
    db.close();
  } catch {}
  process.exit(1);
});
