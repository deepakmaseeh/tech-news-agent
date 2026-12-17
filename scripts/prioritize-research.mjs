import Database from 'better-sqlite3';
const db = new Database('data/agent.db');

const before = db
  .prepare(
    `SELECT id,type,status,priority,attempts,scheduled_at FROM jobs
     WHERE status IN ('pending','running') ORDER BY priority ASC, scheduled_at ASC, id ASC LIMIT 12`
  )
  .all();

// Defer bulk background summarization so interactive research answers promptly.
const deferred = db
  .prepare(
    `UPDATE jobs SET scheduled_at=datetime('now','+2 hours'), last_error=COALESCE(last_error,'Deferred behind interactive research')
     WHERE type='summarize_article' AND status='pending'`
  )
  .run();

// Keep generate_report but after research: bump research to priority 0 (highest).
const researchBoost = db
  .prepare(`UPDATE jobs SET priority=0, scheduled_at=datetime('now') WHERE type='research' AND status='pending'`)
  .run();

const after = db
  .prepare(
    `SELECT id,type,status,priority,attempts,scheduled_at FROM jobs
     WHERE status IN ('pending','running') ORDER BY priority ASC, scheduled_at ASC, id ASC LIMIT 12`
  )
  .all();

console.log(
  JSON.stringify(
    {
      deferredSummaries: deferred.changes,
      researchBoosted: researchBoost.changes,
      before,
      after,
    },
    null,
    2
  )
);
db.close();
