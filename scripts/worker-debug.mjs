import Database from 'better-sqlite3';
const db = new Database('data/agent.db', { readonly: true });
const nowIso = new Date().toISOString();
const nowSqlite = new Date().toISOString().replace('T', ' ').replace(/\.\d+Z$/, '');
const runnable = db
  .prepare(
    `SELECT id,type,status,priority,scheduled_at,lease_owner,lease_until,
      (scheduled_at <= ?) AS due_iso,
      (scheduled_at <= datetime('now')) AS due_sqlite
     FROM jobs WHERE status='pending'
     ORDER BY priority ASC, scheduled_at ASC, id ASC LIMIT 5`
  )
  .all(nowIso);
const running = db.prepare(`SELECT id,type,status,lease_owner,lease_until,attempts FROM jobs WHERE status='running'`).all();
console.log(JSON.stringify({ nowIso, nowSqlite, runnable, running }, null, 2));
db.close();
