import Database from 'better-sqlite3';
const db = new Database('data/agent.db', { readonly: true, fileMustExist: true });
const job173 = db
  .prepare(
    'SELECT id,type,status,attempts,last_error,created_at,started_at,completed_at,substr(payload,1,240) p FROM jobs WHERE id=173'
  )
  .get();
const recentResearch = db
  .prepare(
    `SELECT id,type,status,attempts,substr(coalesce(last_error,''),1,100) err,created_at,completed_at
     FROM jobs WHERE type='research' ORDER BY id DESC LIMIT 8`
  )
  .all();
const active = db
  .prepare(
    `SELECT id,type,status,attempts FROM jobs WHERE status IN ('pending','running') ORDER BY priority ASC, id ASC LIMIT 20`
  )
  .all();
const session = db
  .prepare(
    `SELECT id,status,substr(question,1,120) q,substr(coalesce(answer,''),1,120) a,created_at,completed_at
     FROM research_sessions ORDER BY id DESC LIMIT 5`
  )
  .all();
console.log(JSON.stringify({ job173, recentResearch, active, session }, null, 2));
db.close();
