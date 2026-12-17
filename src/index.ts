import { seedDefaults, recoverAbandonedJobs, db, addAudit } from './db.js';
import { bot, startBot } from './telegram.js';
import { runWorker } from './worker.js';
import { scheduleDueWork } from './scheduler.js';
import { runMaintenance } from './maintenance.js';
import { config } from './config.js';

seedDefaults();
recoverAbandonedJobs();
const controller=new AbortController();
let shuttingDown=false;
const workerTasks:Promise<void>[]=[];
let maintenanceTask:Promise<void>=Promise.resolve();
let schedulerTimer:NodeJS.Timeout|undefined;
let maintenanceTimer:NodeJS.Timeout|undefined;

const botTask=startBot(controller.signal);

async function shutdown(signal:string) {
  if(shuttingDown) return;
  shuttingDown=true;
  console.log(`[app] received ${signal}; stopping new work and draining active operations`);
  controller.abort();
  if(schedulerTimer) clearInterval(schedulerTimer);
  if(maintenanceTimer) clearInterval(maintenanceTimer);
  await Promise.allSettled([botTask,...workerTasks,maintenanceTask]);
  try { db.pragma('wal_checkpoint(TRUNCATE)'); } catch {}
  try { db.close(); } catch {}
  console.log('[app] shutdown complete');
  process.exit(0);
}

process.on('SIGINT',()=>void shutdown('SIGINT'));
process.on('SIGTERM',()=>void shutdown('SIGTERM'));
process.on('uncaughtException',error=>{
  console.error('[app] uncaught exception',error);
  try { addAudit('uncaught_exception',{message:error.message}); } catch {}
  void shutdown('uncaughtException');
});
process.on('unhandledRejection',reason=>{
  console.error('[app] unhandled rejection',reason);
  try { addAudit('unhandled_rejection',{reason:String(reason)}); } catch {}
});

console.log('[app] Local Technology Intelligence Agent starting');
console.log(`[app] Database: ${config.DB_PATH}`);
console.log(`[app] Model: ${config.OLLAMA_MODEL} at ${config.OLLAMA_BASE_URL}`);

void botTask.catch(error=>{console.error('[telegram] poller stopped unexpectedly',error);void shutdown('telegram-poller-failed');});
for(let i=0;i<config.MAX_CONCURRENT_FETCHES;i++) {
  const task=runWorker(bot,controller.signal,['fetch_source']);
  workerTasks.push(task);
  void task.catch(error=>{console.error('[worker] fetch worker stopped unexpectedly',error);void shutdown('fetch-worker-failed');});
}
const aiTask=runWorker(bot,controller.signal,[
  'research','daily_digest','weekly_digest','extract_claims','source_discovery',
  'breaking_alert','summarize_article','generate_report','deliver_report','process_pipeline'
]);
workerTasks.push(aiTask);
void aiTask.catch(error=>{console.error('[worker] AI worker stopped unexpectedly',error);void shutdown('ai-worker-failed');});
console.log(`[app] Consolidated reporting enabled. Critical security alerts: ${config.CRITICAL_SECURITY_ALERTS_ENABLED?'ON':'OFF (default)'}`);
console.log(`[app] Daily report schedule: ${String(config.DAILY_BRIEFING_HOUR).padStart(2,'0')}:${String(config.DAILY_BRIEFING_MINUTE).padStart(2,'0')} ${config.TIMEZONE}`);

scheduleDueWork();
schedulerTimer=setInterval(()=>{try{scheduleDueWork();}catch(error){console.error('[scheduler]',error);}},60_000);
maintenanceTask=runMaintenance();
maintenanceTimer=setInterval(()=>{maintenanceTask=runMaintenance().catch(error=>console.error('[maintenance]',error));},60*60_000);
