import { db } from './db.js';
import { config } from './config.js';
import fs from 'node:fs';
import path from 'node:path';

let lastBackupDay='';
export async function runMaintenance() {
  const today=new Date().toISOString().slice(0,10);
  if(today!==lastBackupDay) {
    const target=path.join(config.BACKUP_DIR,`agent-${today}.db`);
    try {
      await db.backup(target);
      lastBackupDay=today;
      const files=fs.readdirSync(config.BACKUP_DIR).filter(x=>/^agent-\d{4}-\d{2}-\d{2}\.db$/.test(x)).sort();
      for(const old of files.slice(0,Math.max(0,files.length-7))) fs.rmSync(path.join(config.BACKUP_DIR,old),{force:true});
      console.log(`[maintenance] backup created: ${target}`);
    } catch(error) { console.error('[maintenance] backup failed',error); }
  }
  try {
    db.pragma('wal_checkpoint(PASSIVE)');
    const check=db.pragma('quick_check') as any[];
    if(check[0]?.quick_check!=='ok') console.error('[maintenance] SQLite quick_check reported a problem',check);
    const foreignKeys=db.pragma('foreign_key_check') as any[];
    if(foreignKeys.length) console.error('[maintenance] foreign key violations',foreignKeys.slice(0,20));
    db.prepare("INSERT INTO article_search(article_search) VALUES ('integrity-check')").run();
  } catch(error) { console.error('[maintenance] database health check failed',error); }
  db.prepare("DELETE FROM telegram_inbox WHERE received_at < datetime('now','-30 days') AND status IN ('processed','failed')").run();
  db.prepare("DELETE FROM messages WHERE created_at < datetime('now','-90 days')").run();
  db.prepare("DELETE FROM research_sessions WHERE created_at < datetime('now','-90 days')").run();
  db.prepare("DELETE FROM jobs WHERE status IN ('completed','dead_letter') AND created_at < datetime('now','-90 days')").run();
  db.prepare("DELETE FROM fetch_runs WHERE started_at < datetime('now','-180 days')").run();
  db.prepare("UPDATE fetch_runs SET status='abandoned',finished_at=datetime('now'),error='Recovered as abandoned during maintenance' WHERE status='running' AND started_at < datetime('now','-10 minutes')").run();
  db.prepare("UPDATE articles SET content=NULL WHERE first_seen_at < datetime('now','-90 days') AND content IS NOT NULL").run();
  db.prepare("DELETE FROM article_versions WHERE captured_at < datetime('now','-90 days')").run();
  db.prepare("DELETE FROM audit_log WHERE created_at < datetime('now','-180 days')").run();
}
