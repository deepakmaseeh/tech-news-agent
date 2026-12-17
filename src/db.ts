import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';
import { config } from './config.js';
import type { SourceRecord, JobRecord } from './types.js';
import { acquireInstanceLock } from './instance-lock.js';

fs.mkdirSync(config.DATA_DIR, { recursive: true });
fs.mkdirSync(config.BACKUP_DIR, { recursive: true });
fs.mkdirSync(config.LOG_DIR, { recursive: true });
acquireInstanceLock(config.DATA_DIR);

export const db = new Database(config.DB_PATH);
const sqliteVersion=(db.prepare('SELECT sqlite_version() AS version').get() as {version:string}).version;
const [major=0,minor=0,patch=0]=sqliteVersion.split('.').map(Number);
const versionNumber=major*1_000_000+minor*1_000+patch;
if(versionNumber<3_051_003) { db.close(); throw new Error(`SQLite ${sqliteVersion} is too old. Require SQLite 3.51.3 or newer for the WAL-reset fix.`); }
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');
db.pragma('busy_timeout = 5000');
db.pragma('synchronous = FULL');
db.exec(fs.readFileSync(path.resolve('src/schema.sql'), 'utf8'));

// Idempotent additive migration for databases created before Telegram news cards.
const articleColumns = new Set((db.pragma('table_info(articles)') as {name:string}[]).map(column => column.name));
for (const [name, definition] of [['image_url','TEXT'],['summary_en','TEXT'],['summary_hi','TEXT']] as const) {
  if (!articleColumns.has(name)) db.exec(`ALTER TABLE articles ADD COLUMN ${name} ${definition}`);
}
db.prepare('INSERT OR IGNORE INTO schema_migrations(version) VALUES (2)').run();

export function seedDefaults() {
  const insertSource = db.prepare(`INSERT OR IGNORE INTO sources
    (name,url,source_type,language,category,reliability_notes,poll_interval_minutes,next_run_at)
    VALUES (@name,@url,@type,@language,@category,@notes,@interval,datetime('now'))`);
  const sources = [
    ['OpenAI News','https://openai.com/news/rss.xml','rss','en','ai','Official company announcements',15],
    ['Google DeepMind','https://deepmind.google/blog/rss.xml','rss','en','ai','Official research and product announcements',30],
    ['Google AI','https://blog.google/innovation-and-ai/technology/ai/rss/','rss','en','ai','Official Google AI updates',30],
    ['Google Research','https://research.google/blog/rss/','rss','en','research','Official research blog',60],
    ['Hugging Face Blog','https://huggingface.co/blog/feed.xml','rss','en','ai','Official ecosystem and model updates',30],
    ['Mistral AI News','https://mistral.ai/news/rss','rss','en','ai','Official company announcements; validate endpoint',30],
    ['NVIDIA Blog','https://blogs.nvidia.com/feed/','rss','en','hardware','Official hardware and AI infrastructure updates',30],
    ['AWS Machine Learning','https://aws.amazon.com/blogs/machine-learning/feed/','rss','en','infrastructure','Official cloud ML engineering updates',60],
    ['GitHub Blog','https://github.blog/feed/','rss','en','software','Official developer platform updates',30],
    ['Meta Engineering','https://engineering.fb.com/feed/','rss','en','software','Official engineering articles',60],
    ['Microsoft Research','https://www.microsoft.com/en-us/research/feed/','rss','en','research','Official research publications and updates',60],
    ['Cloudflare Blog','https://blog.cloudflare.com/rss/','rss','en','infrastructure','Official engineering and infrastructure updates',30],
    ['Ollama Blog','https://ollama.com/blog/rss.xml','rss','en','ai','Official local inference runtime updates',30],
    ['Apple Machine Learning Research','https://machinelearning.apple.com/rss.xml','rss','en','research','Official ML research notes',60],
    ['PyTorch Blog','https://pytorch.org/blog/feed.xml','rss','en','software','Official framework and ecosystem updates',60],
    ['CISA Cybersecurity Advisories','https://www.cisa.gov/cybersecurity-advisories/all.xml','rss','en','security','Official US government cybersecurity advisories; not India-specific',15],
    ['Ars Technica AI','https://arstechnica.com/ai/feed/','rss','en','technology-press','Independent technology reporting',30],
    ['TechCrunch AI','https://techcrunch.com/category/artificial-intelligence/feed/','rss','en','technology-press','Independent AI industry reporting',30],
    ['Gadgets 360 English','https://www.gadgets360.com/rss/feeds','rss','en','india-tech','Indian technology reporting; attribute source',30],
    ['Gadgets 360 Hindi','https://hindi.gadgets360.com/rssfeed','rss','hi','india-tech','Hindi RSS; personal non-commercial use and attribution required',30],
    ['91mobiles Hindi','https://www.91mobiles.com/hindi/feed/','rss','hi','india-tech','Hindi devices and technology reporting; validate feed availability',60],
    ['arXiv cs.AI','https://rss.arxiv.org/rss/cs.AI','rss','en','research','Academic preprints; not peer-reviewed by default',1440],
    ['arXiv cs.CL','https://rss.arxiv.org/rss/cs.CL','rss','en','research','Academic preprints; not peer-reviewed by default',1440],
    ['arXiv cs.LG','https://rss.arxiv.org/rss/cs.LG','rss','en','research','Academic preprints; not peer-reviewed by default',1440],
    ['arXiv cs.CR','https://rss.arxiv.org/rss/cs.CR','rss','en','security','Academic preprints; not peer-reviewed by default',1440]
  ];
  const tx = db.transaction(() => {
    for (const [name,url,type,language,category,notes,interval] of sources) {
      insertSource.run({name,url,type,language,category,notes,interval});
    }
    const insertTopic = db.prepare('INSERT OR IGNORE INTO topics(name,aliases,description) VALUES (?,?,?)');
    for (const [name,aliases,description] of [
      ['AI and LLMs',['artificial intelligence','large language model','llm','qwen','ollama','openai','gemini'],'AI models, research, inference and agents'],
      ['Software Engineering',['programming','developer tools','typescript','node.js','github','framework'],'Software development and engineering'],
      ['Hardware and Infrastructure',['gpu','nvidia','amd','cuda','datacenter','cloud','inference'],'Computing hardware and infrastructure'],
      ['Cybersecurity',['security','vulnerability','cve','exploit','patch'],'Security research and advisories'],
      ['Research Papers',['arxiv','paper','preprint','benchmark','research'],'Scientific and technical research'],
      ['India Technology',['india','indian','hindi','startup','telecom'],'Technology developments from India']
    ] as const) insertTopic.run(name, JSON.stringify(aliases), description);
  });
  tx();
}


export function recoverAbandonedJobs() {
  const tx=db.transaction(()=>{
    const running=db.prepare("SELECT id,attempts FROM jobs WHERE status='running'").all() as {id:number;attempts:number}[];
    for(const job of running) {
      db.prepare("UPDATE job_attempts SET finished_at=datetime('now'),error='Recovered after application restart' WHERE job_id=? AND attempt=? AND finished_at IS NULL").run(job.id,job.attempts);
    }
    db.prepare("UPDATE jobs SET status='pending',scheduled_at=datetime('now'),lease_owner=NULL,lease_until=NULL,heartbeat_at=NULL,last_error='Recovered after application restart' WHERE status='running'").run();
    return running.length;
  });
  const count=tx();
  if(count) addAudit('jobs_recovered_after_restart',{count});
  return count;
}

export function addAudit(action: string, details: Record<string, unknown> = {}, actor = 'system') {
  db.prepare('INSERT INTO audit_log(action,actor,details) VALUES (?,?,?)').run(action, actor, JSON.stringify(details));
}

export function listSources(): SourceRecord[] {
  return db.prepare('SELECT * FROM sources ORDER BY category,name').all() as SourceRecord[];
}

export function addJob(type: string, payload: Record<string, unknown>, idempotencyKey: string, priority = 5) {
  const result = db.prepare(`INSERT OR IGNORE INTO jobs(type,payload,idempotency_key,priority)
    VALUES (?,?,?,?)`).run(type, JSON.stringify(payload), idempotencyKey, priority);
  if (result.changes) return Number(result.lastInsertRowid);
  return Number((db.prepare('SELECT id FROM jobs WHERE idempotency_key=?').get(idempotencyKey) as any)?.id);
}

export function claimJob(owner: string, allowedTypes?: string[]): JobRecord | undefined {
  const now = new Date().toISOString();
  const tx = db.transaction(() => {
    db.prepare(`UPDATE jobs SET status='pending',lease_owner=NULL,lease_until=NULL
      WHERE status='running' AND lease_until < ?`).run(now);
    const typeClause=allowedTypes?.length ? ` AND type IN (${allowedTypes.map(()=>'?').join(',')})` : '';
    const job = db.prepare(`SELECT * FROM jobs WHERE status='pending' AND scheduled_at <= ?${typeClause}
      ORDER BY priority ASC, scheduled_at ASC, id ASC LIMIT 1`).get(now,...(allowedTypes ?? [])) as JobRecord | undefined;
    if (!job) return undefined;
    const lease = new Date(Date.now() + 300_000).toISOString();
    db.prepare(`UPDATE jobs SET status='running',lease_owner=?,lease_until=?,heartbeat_at=?,
      attempts=attempts+1,started_at=? WHERE id=?`).run(owner, lease, now, now, job.id);
    db.prepare('INSERT INTO job_attempts(job_id,attempt,started_at) VALUES (?,?,?)').run(job.id, job.attempts + 1, now);
    return { ...job, status: 'running' as const, attempts: job.attempts + 1, lease_until: lease };
  });
  return tx();
}

export function completeJob(id: number, result: unknown = {}) {
  const now = new Date().toISOString();
  db.prepare(`UPDATE jobs SET status='completed',result=?,completed_at=?,lease_owner=NULL,lease_until=NULL
    WHERE id=?`).run(JSON.stringify(result), now, id);
  db.prepare(`UPDATE job_attempts SET finished_at=? WHERE job_id=? AND attempt=(SELECT attempts FROM jobs WHERE id=?)`).run(now,id,id);
}

export function failJob(job: JobRecord, error: unknown) {
  const message = error instanceof Error ? error.message : String(error);
  const now = new Date().toISOString();
  const dead = job.attempts >= job.max_attempts;
  const delayMs = Math.min(60 * 60_000, 15_000 * 2 ** Math.max(0, job.attempts - 1)) + Math.floor(Math.random() * 5000);
  const next = new Date(Date.now() + delayMs).toISOString();
  db.prepare(`UPDATE jobs SET status=?,scheduled_at=?,last_error=?,lease_owner=NULL,lease_until=NULL
    WHERE id=?`).run(dead ? 'dead_letter' : 'pending', next, message.slice(0,2000), job.id);
  db.prepare(`UPDATE job_attempts SET finished_at=?,error=? WHERE job_id=? AND attempt=?`).run(now,message.slice(0,2000),job.id,job.attempts);
}

export function getConversation(userId: number, chatId: number) {
  db.prepare(`INSERT OR IGNORE INTO conversations(telegram_user_id,chat_id,language) VALUES (?,?,?)`).run(userId,chatId,config.APP_LANGUAGE);
  return db.prepare('SELECT * FROM conversations WHERE telegram_user_id=? AND chat_id=?').get(userId,chatId) as {id:number;language:string};
}

export function saveMessage(conversationId: number, role: string, content: string) {
  db.prepare('INSERT INTO messages(conversation_id,role,content) VALUES (?,?,?)').run(conversationId,role,content.slice(0,20000));
}

export function searchArticles(query: string, limit = 8) {
  const safe = query.replace(/["*():^{}]/g,' ').trim().split(/\s+/).filter(Boolean).slice(0,12).map(x=>`"${x}"`).join(' OR ');
  if (!safe) return [];
  try {
    return db.prepare(`SELECT a.id,a.title,a.canonical_url,a.summary,a.content,a.published_at,a.language,s.name AS source_name
      FROM article_search f JOIN articles a ON a.id=f.rowid JOIN sources s ON s.id=a.source_id
      WHERE article_search MATCH ? ORDER BY bm25(article_search),a.published_at DESC LIMIT ?`).all(safe,limit) as any[];
  } catch { return []; }
}

export function getStats() {
  return {
    sources: (db.prepare('SELECT count(*) n FROM sources WHERE enabled=1').get() as any).n,
    articles: (db.prepare('SELECT count(*) n FROM articles').get() as any).n,
    events: (db.prepare('SELECT count(*) n FROM events').get() as any).n,
    pendingJobs: (db.prepare("SELECT count(*) n FROM jobs WHERE status IN ('pending','running')").get() as any).n,
    failedJobs: (db.prepare("SELECT count(*) n FROM jobs WHERE status='dead_letter'").get() as any).n,
    failedTelegramUpdates: (db.prepare("SELECT count(*) n FROM telegram_inbox WHERE status='failed'").get() as any).n,
    dbBytes: Number((db.pragma('page_count') as any)[0].page_count) * Number((db.pragma('page_size') as any)[0].page_size)
  };
}
