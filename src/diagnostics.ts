import { db, getStats } from './db.js';
import { ollamaHealth } from './ollama.js';
const version=db.prepare('SELECT sqlite_version() version').get() as any;
const fts=db.prepare("SELECT count(*) n FROM sqlite_master WHERE type='table' AND name='article_search'").get() as any;
const sqliteParts=version.version.split('.').map(Number);
const supported=sqliteParts[0]*1_000_000+sqliteParts[1]*1_000+sqliteParts[2]>=3_051_003;
const integrity=db.pragma('quick_check') as any[];
const foreignKeys=db.pragma('foreign_key_check') as any[];
let ftsIntegrity=true;
try { db.prepare("INSERT INTO article_search(article_search) VALUES ('integrity-check')").run(); } catch { ftsIntegrity=false; }
const ollama=await ollamaHealth();
console.log(JSON.stringify({sqlite:version.version,minimumSqliteVersion:'3.51.3',supported,fts5:Boolean(fts.n),integrity:integrity[0]?.quick_check,foreignKeyViolations:foreignKeys.length,ftsIntegrity,stats:getStats(),ollama},null,2));
if(!supported || !fts.n || integrity[0]?.quick_check!=='ok' || foreignKeys.length>0 || !ftsIntegrity) process.exitCode=1;
