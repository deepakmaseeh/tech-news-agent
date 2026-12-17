import { randomUUID } from 'node:crypto';
import { db, claimJob, completeJob, failJob, addJob } from './db.js';
import { fetchSource } from './fetcher.js';
import { processUnlinkedArticles, createDigest, answerQuestion, extractClaims, generateArticleSummaries } from './research.js';
import type { JobRecord, SourceRecord } from './types.js';
import type { Bot } from 'grammy';
import { config } from './config.js';
import { sendArticleCard } from './news-card.js';
import { getConversation } from './db.js';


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
    const summaryCandidates=db.prepare(`SELECT id FROM articles WHERE source_id=? AND (summary_en IS NULL OR summary_hi IS NULL)
      ORDER BY importance DESC,first_seen_at DESC LIMIT 5`).all(source.id) as {id:number}[];
    for(const article of summaryCandidates) addJob('summarize_article',{articleId:article.id},`article-summary-${article.id}`,4);
    const claimCandidates=db.prepare(`SELECT a.id FROM articles a LEFT JOIN claims c ON c.event_id=a.event_id WHERE a.source_id=? AND a.importance>=3 AND c.id IS NULL ORDER BY a.first_seen_at DESC LIMIT 2`).all(source.id) as {id:number}[];
    for(const article of claimCandidates) addJob('extract_claims',{articleId:article.id},`claims-${article.id}`,7);
    const newAlerts=db.prepare(`SELECT a.id,a.event_id FROM articles a
      WHERE a.source_id=? AND a.importance>=4
      AND NOT EXISTS (SELECT 1 FROM articles prior JOIN alerts_sent sent ON sent.article_id=prior.id
        WHERE (a.event_id IS NULL AND prior.id=a.id) OR (a.event_id IS NOT NULL AND prior.event_id=a.event_id))
      ORDER BY a.first_seen_at DESC LIMIT 5`).all(source.id) as {id:number;event_id:number|null}[];
    for(const article of newAlerts) {
      const key=article.event_id ? `breaking-event-${article.event_id}` : `breaking-alert-${article.id}`;
      addJob('breaking_alert',{articleId:article.id},key,1);
    }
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
    const article=db.prepare(`SELECT a.id,a.title,a.summary,a.summary_en,a.summary_hi,a.image_url,a.canonical_url,a.published_at,a.category,a.importance,s.name source_name,
      (SELECT count(DISTINCT axs.source_id) FROM article_sources axs JOIN articles ae ON ae.id=axs.article_id WHERE (a.event_id IS NULL AND ae.id=a.id) OR (a.event_id IS NOT NULL AND ae.event_id=a.event_id)) source_count
      FROM articles a JOIN sources s ON s.id=a.source_id WHERE a.id=?`).get(Number(payload.articleId)) as any;
    if(!article) throw new Error('Breaking alert article no longer exists.');
    try { await generateArticleSummaries(article.id); } catch(error) { console.warn('[worker] bilingual card summary unavailable; using source fallback',error); }
    const refreshed=db.prepare(`SELECT a.id,a.title,a.summary,a.summary_en,a.summary_hi,a.image_url,a.canonical_url,a.published_at,a.category,a.importance,s.name source_name,
      (SELECT count(DISTINCT axs.source_id) FROM article_sources axs JOIN articles ae ON ae.id=axs.article_id WHERE (a.event_id IS NULL AND ae.id=a.id) OR (a.event_id IS NOT NULL AND ae.event_id=a.event_id)) source_count
      FROM articles a JOIN sources s ON s.id=a.source_id WHERE a.id=?`).get(article.id) as any;
    const conversation=getConversation(config.TELEGRAM_ALLOWED_USER_ID,config.TELEGRAM_ALLOWED_USER_ID);
    const language=(['english','hindi','both'].includes(conversation.language)?conversation.language:'both') as 'english'|'hindi'|'both';
    await sendArticleCard(bot,config.TELEGRAM_ALLOWED_USER_ID,refreshed,language);
    db.prepare('INSERT OR IGNORE INTO alerts_sent(article_id) VALUES (?)').run(Number(payload.articleId));
    return {sent:true};
  }
  if(job.type==='summarize_article') return await generateArticleSummaries(Number(payload.articleId));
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
