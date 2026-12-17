import { randomUUID } from 'node:crypto';
import { db, claimJob, completeJob, failJob, addJob, getConversation } from './db.js';
import { fetchSource } from './fetcher.js';
import { processUnlinkedArticles, answerQuestion, extractClaims, generateArticleSummaries } from './research.js';
import { generateAndStoreReport, markReportDelivered, findCriticalSecurityEscalations, getReportForDelivery } from './report.js';
import { deliverVisualBriefing } from './telegram-delivery.js';
import { sendArticleCard } from './news-card.js';
import type { JobRecord, Language, SourceRecord } from './types.js';
import type { Bot } from 'grammy';
import { config } from './config.js';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function sendLong(bot: Bot, chatId: number, text: string) {
  const chunks = text.match(/[\s\S]{1,3800}/g) ?? [text];
  for (const chunk of chunks) await bot.api.sendMessage(chatId, chunk, { link_preview_options: { is_disabled: true } });
}

/**
 * IMPORTANT: fetch / summarize / cluster workers must NOT send ordinary Telegram notifications.
 * Only deliver_report (and optional critical-security bypass) may message the chat for news.
 */
async function handleJob(job: JobRecord, bot: Bot) {
  const payload = JSON.parse(job.payload) as Record<string, any>;

  if (job.type === 'fetch_source') {
    const source = db.prepare('SELECT * FROM sources WHERE id=?').get(payload.sourceId) as SourceRecord | undefined;
    if (!source || !source.enabled) return { skipped: true };
    const result = await fetchSource(source);
    processUnlinkedArticles();
    const summaryCandidates = db
      .prepare(
        `SELECT id FROM articles WHERE source_id=? AND (summary_en IS NULL OR summary_hi IS NULL)
      ORDER BY importance DESC,first_seen_at DESC LIMIT 5`
      )
      .all(source.id) as { id: number }[];
    for (const article of summaryCandidates) {
      addJob('summarize_article', { articleId: article.id }, `article-summary-${article.id}`, 4);
    }
    const claimCandidates = db
      .prepare(
        `SELECT a.id FROM articles a LEFT JOIN claims c ON c.event_id=a.event_id WHERE a.source_id=? AND a.importance>=3 AND c.id IS NULL ORDER BY a.first_seen_at DESC LIMIT 2`
      )
      .all(source.id) as { id: number }[];
    for (const article of claimCandidates) addJob('extract_claims', { articleId: article.id }, `claims-${article.id}`, 7);

    // Ordinary breaking alerts removed. Optional critical-security escalation only.
    if (config.CRITICAL_SECURITY_ALERTS_ENABLED) {
      for (const article of findCriticalSecurityEscalations(3, source.id)) {
        const key = article.event_id ? `critical-sec-event-${article.event_id}` : `critical-sec-${article.id}`;
        addJob('breaking_alert', { articleId: article.id, criticalSecurity: true }, key, 1);
      }
    }
    return result;
  }

  if (job.type === 'research') {
    const answer = await answerQuestion(
      String(payload.question),
      payload.language ?? 'both',
      payload.conversationId,
      payload.sessionId
    );
    await sendLong(bot, Number(payload.chatId), answer);
    return { sent: true };
  }

  if (job.type === 'daily_digest' || job.type === 'weekly_digest' || job.type === 'generate_report') {
    // Wait briefly for in-flight fetches if requested
    if (payload.waitForCollection) {
      const deadline = Date.now() + config.COLLECT_BEFORE_REPORT_TIMEOUT_MS;
      while (Date.now() < deadline) {
        const running = db
          .prepare(
            `SELECT count(*) n FROM jobs WHERE type='fetch_source' AND status IN ('pending','running')`
          )
          .get() as { n: number };
        if (!running.n) break;
        await sleep(2000);
      }
    }
    const report = await generateAndStoreReport({
      hours: payload.hours ?? (job.type === 'weekly_digest' ? 168 : config.REPORT_COVERAGE_HOURS),
      language: payload.language ?? 'both',
      trigger: payload.trigger ?? job.type,
      force: Boolean(payload.force),
    });
    addJob(
      'deliver_report',
      { reportId: report.reportId, chatId: payload.chatId ?? config.TELEGRAM_ALLOWED_USER_ID },
      `deliver-report-${report.reportId}`,
      1
    );
    return { reportId: report.reportId, deduped: report.deduped };
  }

  if (job.type === 'deliver_report') {
    const reportId = Number(payload.reportId);
    const row = getReportForDelivery(reportId);
    if (!row?.body_html) throw new Error(`Report ${reportId} has no body to deliver`);
    if (row.status === 'delivered' && !payload.force) return { skipped: true, reason: 'already_delivered' };
    const chatId = Number(payload.chatId ?? config.TELEGRAM_ALLOWED_USER_ID);
    const language = (['english', 'hindi', 'both'].includes(row.language) ? row.language : 'both') as Language;
    const result = await deliverVisualBriefing(bot, chatId, row.body_html, row.body_json, language);
    markReportDelivered(reportId, result.parts, chatId);
    return result;
  }

  if (job.type === 'process_pipeline') {
    processUnlinkedArticles(150);
    const pending = db
      .prepare(
        `SELECT id FROM articles WHERE (summary_en IS NULL OR summary_hi IS NULL) AND first_seen_at >= datetime('now','-48 hours') ORDER BY importance DESC LIMIT 15`
      )
      .all() as { id: number }[];
    for (const article of pending) addJob('summarize_article', { articleId: article.id }, `article-summary-${article.id}`, 4);
    return { clustered: true, summarizeQueued: pending.length };
  }

  if (job.type === 'extract_claims') return { claims: await extractClaims(Number(payload.articleId)) };

  if (job.type === 'breaking_alert') {
    // Only reachable when CRITICAL_SECURITY_ALERTS_ENABLED queues these jobs.
    if (!config.CRITICAL_SECURITY_ALERTS_ENABLED && !payload.criticalSecurity) {
      return { skipped: true, reason: 'critical_security_alerts_disabled' };
    }
    const article = db
      .prepare(
        `SELECT a.id,a.title,a.summary,a.summary_en,a.summary_hi,a.image_url,a.canonical_url,a.published_at,a.category,a.importance,s.name source_name,
      1 as source_count
      FROM articles a JOIN sources s ON s.id=a.source_id WHERE a.id=?`
      )
      .get(Number(payload.articleId)) as any;
    if (!article) throw new Error('Critical security article no longer exists.');
    try {
      await generateArticleSummaries(article.id);
    } catch (error) {
      console.warn('[worker] bilingual summary unavailable for security alert', error);
    }
    const refreshed = db
      .prepare(
        `SELECT a.id,a.title,a.summary,a.summary_en,a.summary_hi,a.image_url,a.canonical_url,a.published_at,a.category,a.importance,s.name source_name,1 as source_count
      FROM articles a JOIN sources s ON s.id=a.source_id WHERE a.id=?`
      )
      .get(article.id) as any;
    const conversation = getConversation(config.TELEGRAM_ALLOWED_USER_ID, config.TELEGRAM_ALLOWED_USER_ID);
    const language = (['english', 'hindi', 'both'].includes(conversation.language)
      ? conversation.language
      : 'both') as 'english' | 'hindi' | 'both';
    await bot.api.sendMessage(
      config.TELEGRAM_ALLOWED_USER_ID,
      '<b>CRITICAL SECURITY ALERT</b>\nThis bypasses the consolidated digest because CRITICAL_SECURITY_ALERTS_ENABLED=true.',
      { parse_mode: 'HTML' }
    );
    await sendArticleCard(bot, config.TELEGRAM_ALLOWED_USER_ID, refreshed, language);
    db.prepare('INSERT OR IGNORE INTO alerts_sent(article_id) VALUES (?)').run(Number(payload.articleId));
    return { sent: true, criticalSecurity: true };
  }

  if (job.type === 'summarize_article') return await generateArticleSummaries(Number(payload.articleId));
  if (job.type === 'source_discovery') {
    return { message: 'Automatic web-wide discovery is not enabled. Add vetted RSS/Atom sources with /addsource.' };
  }

  throw new Error(`Unknown job type: ${job.type}`);
}

export async function runWorker(bot: Bot, signal: AbortSignal, allowedTypes: string[]) {
  const owner = `worker-${allowedTypes[0] ?? 'general'}-${randomUUID()}`;
  while (!signal.aborted) {
    const job = claimJob(owner, allowedTypes);
    if (!job) {
      await sleep(1000);
      continue;
    }
    try {
      const result = await handleJob(job, bot);
      completeJob(job.id, result);
    } catch (error) {
      console.error('[worker] job failed', job.id, error);
      if (job.type === 'research') {
        try {
          db.prepare(
            "UPDATE research_sessions SET status='failed',answer=?,completed_at=datetime('now') WHERE id=?"
          ).run(String(error).slice(0, 1500), JSON.parse(job.payload).sessionId);
        } catch {}
      }
      if (job.type === 'deliver_report') {
        try {
          db.prepare(
            `INSERT INTO telegram_deliveries(report_id,chat_id,status,parts,error) VALUES (?,?, 'failed', 0, ?)`
          ).run(JSON.parse(job.payload).reportId, config.TELEGRAM_ALLOWED_USER_ID, String(error).slice(0, 1000));
        } catch {}
      }
      failJob(job, error);
    }
  }
}
