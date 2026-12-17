import Database from 'better-sqlite3';
const db = new Database('data/agent.db');
const cancelled = db
  .prepare(
    `UPDATE jobs SET status='dead_letter', last_error='Cancelled to unblock interactive research', lease_owner=NULL, lease_until=NULL
     WHERE type IN ('generate_report','process_pipeline') AND status IN ('pending','running')`
  )
  .run();
const boosted = db.prepare(`UPDATE jobs SET priority=0, scheduled_at=datetime('now'), status='pending' WHERE id=173`).run();
console.log(JSON.stringify({ cancelled: cancelled.changes, boosted: boosted.changes }, null, 2));
db.close();
