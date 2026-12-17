import { randomUUID } from 'node:crypto';
import { db, claimJob, completeJob, failJob, addJob } from './db.js';
import { fetchSource } from './fetcher.js';
import { processUnlinkedArticles, createDigest, answerQuestion, extractClaims, createBreakingAlert } from './research.js';
import type { JobRecord, SourceRecord } from './types.js';
import type { Bot } from 'grammy';
import { config } from './config.js';


const sleep=(ms:number)=>new Promise(r=>setTimeout(r,ms));

async function sendLong(bot:Bot,chatId:number,text:string) {
  const chunks=text.match(/[\s\S]{1,3800}/g) ?? [text];
  for (const chunk of chunks) await bot.api.sendMessage(chatId,chunk,{link_preview_options:{is_disabled:true}});
}

async function handleJob(job:JobRecord,bot:Bot) {
  const payload=JSON.parse(job.payload) as Record<string,any>;
  if(job.type==='fetch_source') {
    const source=db.prepare('SELECT * FROM sources WHERE id=?').get(payload.sourceId) as SourceRecord|undefined;
    if(!source || !source.enabled) return {skipped:true};
    const result=await fetchSource(source);
    processUnlinkedArticles();
    const claimCandidates=db.prepare(`SELECT a.id FROM articles a LEFT JOIN claims c ON c.event_id=a.event_id WHERE a.source_id=? AND a.importance>=3 AND c.id IS NULL ORDER BY a.first_seen_at DESC LIMIT 2`).all(source.id) as {id:number}[];
    for(const article of claimCandidates) addJob('extract_claims',{articleId:article.id},`claims-${article.id}`,7);
    const newAlerts=db.prepare(`SELECT a.id FROM articles a LEFT JOIN alerts_sent x ON x.article_id=a.id
      WHERE a.source_id=? AND x.article_id IS NULL AND a.importance>=4 ORDER BY a.first_seen_at DESC LIMIT 5`).all(source.id) as {id:number}[];
    for(const article of newAlerts) addJob('breaking_alert',{articleId:article.id},`breaking-alert-${article.id}`,1);
    return result;
  }
  if(job.type==='research') {
    const answer=await answerQuestion(String(payload.question),payload.language ?? 'both',payload.conversationId,payload.sessionId);
    await sendLong(bot,Number(payload.chatId),answer);
    return {sent:true};
  }
  if(job.type==='daily_digest' || job.type==='weekly_digest') {
    const digest=await createDigest(job.type==='daily_digest'?'daily':'weekly',payload.language ?? 'both',`job-${job.id}`);
    await sendLong(bot,config.TELEGRAM_ALLOWED_USER_ID,digest);
    return {sent:true};
  }
  if(job.type==='extract_claims') return {claims:await extractClaims(Number(payload.articleId))};
  if(job.type==='breaking_alert') {
    const text=await createBreakingAlert(Number(payload.articleId));
    await sendLong(bot,config.TELEGRAM_ALLOWED_USER_ID,text);
    db.prepare('INSERT OR IGNORE INTO alerts_sent(article_id) VALUES (?)').run(Number(payload.articleId));
    return {sent:true};
  }
  if(job.type==='source_discovery') return {message:'Automatic web-wide discovery is not enabled. Add vetted RSS/Atom sources with /addsource.'};
  throw new Error(`Unknown job type: ${job.type}`);
}

export async function runWorker(bot:Bot,signal:AbortSignal,allowedTypes:string[]) {
  const owner=`worker-${allowedTypes[0] ?? 'general'}-${randomUUID()}`;
  while(!signal.aborted) {
    const job=claimJob(owner,allowedTypes);
    if(!job) { await sleep(1000); continue; }
    try {
      const result=await handleJob(job,bot);
      completeJob(job.id,result);
    } catch(error) {
      console.error('[worker] job failed',job.id,error);
      if(job.type==='research') {
        try { db.prepare("UPDATE research_sessions SET status='failed',answer=?,completed_at=datetime('now') WHERE id=?").run(String(error).slice(0,1500),JSON.parse(job.payload).sessionId); } catch {}
      }
      failJob(job,error);
    }
  }
}
