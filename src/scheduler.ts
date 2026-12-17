import { db, addJob } from './db.js';
import { config } from './config.js';

function localParts(date: Date) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: config.TIMEZONE,
    weekday: 'short',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date);
  return Object.fromEntries(parts.map((p) => [p.type, p.value]));
}
function setting(key: string) {
  return (db.prepare('SELECT value FROM app_settings WHERE key=?').get(key) as any)?.value as string | undefined;
}
function setSetting(key: string, value: string) {
  db.prepare(
    "INSERT INTO app_settings(key,value,updated_at) VALUES (?,?,datetime('now')) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at"
  ).run(key, value);
}

export function scheduleDueWork() {
  const now = new Date();
  const p = localParts(now);
  const hour = Number(p.hour);
  const minute = Number(p.minute);
  const today = `${p.year}-${p.month}-${p.day}`;

  // Default consolidated report: 21:00 Asia/Kolkata (configurable via DAILY_BRIEFING_*)
  const dailyDue =
    hour > config.DAILY_BRIEFING_HOUR ||
    (hour === config.DAILY_BRIEFING_HOUR && minute >= config.DAILY_BRIEFING_MINUTE);
  if (dailyDue && setting('last_daily_key') !== today) {
    addJob(
      'generate_report',
      {
        language: config.APP_LANGUAGE,
        trigger: 'daily_schedule',
        waitForCollection: true,
        hours: config.REPORT_COVERAGE_HOURS,
      },
      `daily-report-${today}`,
      2
    );
    addJob('process_pipeline', { trigger: 'pre_report' }, `pipeline-${today}`, 3);
    setSetting('last_daily_key', today);
  }

  const weekdayMap: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  const weekday = weekdayMap[p.weekday as string] ?? 0;
  const daysSinceWeekly = (weekday - config.WEEKLY_BRIEFING_DAY + 7) % 7;
  const currentDate = new Date(Date.UTC(Number(p.year), Number(p.month) - 1, Number(p.day)));
  currentDate.setUTCDate(currentDate.getUTCDate() - daysSinceWeekly);
  const weeklyDate = currentDate.toISOString().slice(0, 10);
  const weeklyKey = `${weeklyDate}-weekly`;
  const weeklyDue =
    daysSinceWeekly > 0 ||
    hour > config.WEEKLY_BRIEFING_HOUR ||
    (hour === config.WEEKLY_BRIEFING_HOUR && minute >= config.WEEKLY_BRIEFING_MINUTE);
  if (weeklyDue && setting('last_weekly_key') !== weeklyKey) {
    addJob(
      'generate_report',
      { language: config.APP_LANGUAGE, trigger: 'weekly_schedule', hours: 168, waitForCollection: true },
      `weekly-report-${weeklyDate}`,
      1
    );
    setSetting('last_weekly_key', weeklyKey);
  }

  const due = db
    .prepare(
      "SELECT id FROM sources WHERE enabled=1 AND (next_run_at IS NULL OR next_run_at <= datetime('now')) LIMIT 20"
    )
    .all() as { id: number }[];
  for (const source of due) {
    const active = db
      .prepare(
        "SELECT id FROM jobs WHERE type='fetch_source' AND status IN ('pending','running') AND idempotency_key LIKE ? LIMIT 1"
      )
      .get(`fetch-${source.id}-%`);
    if (!active) addJob('fetch_source', { sourceId: source.id }, `fetch-${source.id}-${Math.floor(Date.now() / 60000)}`, 4);
  }
}

/** Queue a full collection pass for all enabled sources (manual /collect). */
export function queueFullCollection(trigger = 'manual'): number {
  const sources = db.prepare('SELECT id FROM sources WHERE enabled=1').all() as { id: number }[];
  const run = db
    .prepare(
      `INSERT INTO collection_runs(status,sources_attempted,trigger_source) VALUES ('running',?,?)`
    )
    .run(sources.length, trigger);
  const stamp = Math.floor(Date.now() / 1000);
  let queued = 0;
  for (const source of sources) {
    const id = addJob('fetch_source', { sourceId: source.id, collectionRunId: run.lastInsertRowid }, `manual-fetch-${source.id}-${stamp}`, 3);
    if (id) queued += 1;
  }
  addJob('process_pipeline', { trigger, collectionRunId: run.lastInsertRowid }, `manual-pipeline-${stamp}`, 4);
  return queued;
}
