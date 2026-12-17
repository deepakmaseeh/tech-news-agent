import Database from 'better-sqlite3';
const db = new Database('data/agent.db', { readonly: true });
const a = db
  .prepare(
    'SELECT id,title,summary_en,summary_hi FROM articles WHERE summary_en IS NOT NULL AND summary_hi IS NOT NULL ORDER BY id DESC LIMIT 1'
  )
  .get();
const fail = db
  .prepare('SELECT id,name,failure_count,substr(last_error,1,120) as err FROM sources WHERE failure_count>0')
  .all();
const dead = db
  .prepare(
    "SELECT id,type,substr(coalesce(last_error,''),1,100) as err FROM jobs WHERE status='dead_letter' ORDER BY id DESC LIMIT 3"
  )
  .all();
console.log(JSON.stringify({ cachedTranslation: a, failedSources: fail, deadJobs: dead }, null, 2));
db.close();
