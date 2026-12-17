import { Bot } from 'grammy';
import { config } from './config.js';
import { db, addJob, addAudit, getConversation, listSources, getStats } from './db.js';
import { searchArticles } from './db.js';
import { discoverFeeds } from './fetcher.js';
import { ollamaHealth } from './ollama.js';
import { getLatestDeliveredReport } from './report.js';
import { queueFullCollection } from './scheduler.js';
import { deliverVisualBriefing } from './telegram-delivery.js';
import { answerQuestion, resolveResearchLanguage } from './research.js';
import type { Language } from './types.js';

export const bot = new Bot(config.TELEGRAM_BOT_TOKEN);

async function replyLong(ctx:any,text:string) {
  const chunks=text.match(/[\s\S]{1,3800}/g) ?? [text];
  for(const chunk of chunks) await ctx.reply(chunk,{link_preview_options:{is_disabled:true}});
}

/** Keep the Telegram "typing…" indicator alive while local inference runs. */
async function withTyping<T>(ctx: { api: Bot['api']; chat: { id: number } }, work: () => Promise<T>): Promise<T> {
  let active = true;
  const pulse = (async () => {
    while (active) {
      try {
        await ctx.api.sendChatAction(ctx.chat.id, 'typing');
      } catch {
        /* ignore */
      }
      await new Promise((r) => setTimeout(r, 4000));
    }
  })();
  try {
    return await work();
  } finally {
    active = false;
    await pulse;
  }
}

bot.use(async(ctx,next)=>{
  const userId=ctx.from?.id;
  if(userId!==config.TELEGRAM_ALLOWED_USER_ID || ctx.chat?.type!=='private') {
    if(ctx.chat?.type==='private') await ctx.reply('This is a private research assistant. This Telegram account is not authorized.');
    return;
  }
  await next();
});

async function getLanguage(userId:number,chatId:number):Promise<Language> {
  const conversation=getConversation(userId,chatId);
  return conversation.language as Language;
}

bot.command('start',async ctx=>{
  const conversation=getConversation(ctx.from!.id,ctx.chat!.id);
  await ctx.reply(`Your local technology intelligence agent is connected.\n\nCoverage: AI, software, hardware, infrastructure, cybersecurity and technology research.\nLanguages: ${conversation.language}.\n\nUse /help to see commands. Your research database and AI inference run on your own machine.`);
});

bot.command('help',async ctx=>ctx.reply([
  'TECH NEWS INTELLIGENCE AGENT',
  '/status — application, database and local model health',
  '/latest — latest consolidated briefing (not individual articles)',
  '/report — generate and deliver today’s consolidated report',
  '/collect — queue a full source collection pass',
  '/briefing — alias for /report',
  '/research <question> — investigate collected research',
  '/ask <question> — ask about stored evidence',
  '/compare <subject A> vs <subject B> — compare collected coverage',
  '/timeline <topic> — view related event history',
  '/sources — source registry and health',
  '/source enable|disable <id> — control a source',
  '/retry <job-id> — retry a dead-letter job',
  '/addsource name | https://feed-url | en/hi | category',
  '/topics — monitored topics',
  '/trends — recent topic activity',
  '/discover <homepage> — find advertised RSS/Atom feeds',
  '/jobs — queue status',
  '/language english|hindi|both — research answers default to English; Hindi only if set to hindi or you ask for Hindi',
  '/settings — show key configuration',
  '/help — this message',
  '',
  'News is collected in the background. Telegram receives consolidated reports (default 21:00 IST), not every article.',
  `Critical security per-item alerts: ${config.CRITICAL_SECURITY_ALERTS_ENABLED?'ENABLED':'disabled (default)'}.`
].join('\n')));

bot.command('status',async ctx=>{
  const stats=getStats(); const model=await ollamaHealth();
  const failed=(db.prepare("SELECT count(*) n FROM sources WHERE enabled=1 AND failure_count>0").get() as any).n;
  const telegram=db.prepare("SELECT value FROM app_settings WHERE key='telegram_last_poll_at'").get() as any;
  const telegramError=db.prepare("SELECT value FROM app_settings WHERE key='telegram_last_error'").get() as any;
  const lastReport=getLatestDeliveredReport();
  const reports=(db.prepare('SELECT count(*) n FROM report_runs').get() as {n:number}).n;
  await ctx.reply(`LOCAL AGENT STATUS\n\nDatabase: connected\nSources enabled: ${stats.sources}\nArticles stored: ${stats.articles}\nEvents tracked: ${stats.events}\nReport runs: ${reports}\nLatest report: ${lastReport?`#${lastReport.id}`:'none'}\nPending jobs: ${stats.pendingJobs}\nDead-letter jobs: ${stats.failedJobs}\nFailed Telegram updates: ${stats.failedTelegramUpdates}\nTelegram last poll: ${telegram?.value??'not connected'}\nTelegram error: ${telegramError?.value??'none'}\nSources with errors: ${failed}\nDatabase size: ${(stats.dbBytes/1024/1024).toFixed(1)} MB\nOllama: ${model.ok?'available':'unavailable'}\nModel: ${config.OLLAMA_MODEL}\nDaily report: ${String(config.DAILY_BRIEFING_HOUR).padStart(2,'0')}:${String(config.DAILY_BRIEFING_MINUTE).padStart(2,'0')} ${config.TIMEZONE}\nPer-article alerts: ${config.CRITICAL_SECURITY_ALERTS_ENABLED?'critical-security only':'disabled'}\n${model.error??''}`);
});

bot.command('latest',async ctx=>{
  const report=getLatestDeliveredReport();
  if(!report) {
    return void await ctx.reply('No consolidated briefing stored yet. Use /collect then /report, or wait for the scheduled 21:00 IST report.');
  }
  await ctx.reply(`Showing latest consolidated report #${report.id}${report.finished_at?` (${report.finished_at})`:''} with visual story cards when images are available.`);
  const language=(['english','hindi','both'].includes(report.language)?report.language:'both') as Language;
  await deliverVisualBriefing(bot, ctx.chat!.id, report.body_html, report.body_json, language);
});

bot.callbackQuery(/^research:(\d+)$/,async ctx=>{
  const articleId=Number(ctx.match[1]);
  const article=db.prepare('SELECT id,title,canonical_url,summary FROM articles WHERE id=?').get(articleId) as {id:number;title:string;canonical_url:string;summary:string|null}|undefined;
  if(!article) { await ctx.answerCallbackQuery({text:'This article is no longer available.'}); return; }
  await ctx.answerCallbackQuery({text:'Researching…'});
  const question=`Research this article using the locally collected evidence. Article: ${article.title}\nURL: ${article.canonical_url}\nSource summary: ${article.summary??'not available'}`;
  await runResearch(ctx, question);
});

async function queueReport(ctx:any, force=false) {
  const lang=await getLanguage(ctx.from!.id,ctx.chat!.id);
  const id=addJob('generate_report',{
    language:lang,
    trigger:'manual_command',
    waitForCollection:true,
    force,
    chatId:ctx.chat!.id,
  }, force ? `manual-report-force-${ctx.update.update_id}` : `manual-report-${ctx.update.update_id}`, 2);
  await ctx.reply(`Consolidated report queued (job #${id}). Collection will finish first when possible; you will receive one briefing, not per-article messages.`);
}

bot.command('report',async ctx=>queueReport(ctx, String(ctx.match||'').trim().toLowerCase()==='force'));
bot.command('briefing',async ctx=>queueReport(ctx,false));

bot.command('collect',async ctx=>{
  const queued=queueFullCollection('telegram_collect');
  await ctx.reply(`Queued collection for ${queued} enabled source(s). Use /jobs to monitor. No Telegram news spam during collection — use /report when ready.`);
});

bot.command('settings',async ctx=>{
  await ctx.reply([
    'CONFIGURATION',
    `Timezone: ${config.TIMEZONE}`,
    `Daily report: ${String(config.DAILY_BRIEFING_HOUR).padStart(2,'0')}:${String(config.DAILY_BRIEFING_MINUTE).padStart(2,'0')}`,
    `Coverage window: ${config.REPORT_COVERAGE_HOURS}h`,
    `Main stories: ${config.REPORT_MAX_MAIN_STORIES} · Secondary: ${config.REPORT_MAX_SECONDARY_STORIES}`,
    `Language default: ${config.APP_LANGUAGE}`,
    `Model: ${config.OLLAMA_MODEL}`,
    `Technical analysis: ${config.ENABLE_TECHNICAL_ANALYSIS?'on':'off'}`,
    `Critical security alerts: ${config.CRITICAL_SECURITY_ALERTS_ENABLED?'ENABLED':'disabled'}`,
    `Fetch concurrency: ${config.MAX_CONCURRENT_FETCHES}`,
  ].join('\n'));
});

async function runResearch(ctx:any,question:string) {
  if(!question.trim()) return void await ctx.reply('Please provide a question after the command.');
  const conversation=getConversation(ctx.from.id,ctx.chat!.id);
  const language=resolveResearchLanguage((conversation.language as Language) || 'english', question);
  db.prepare('INSERT OR IGNORE INTO research_sessions(conversation_id,telegram_update_id,question,status) VALUES (?,?,?,?)')
    .run(conversation.id,ctx.update.update_id,question,'running');
  const session=db.prepare('SELECT id FROM research_sessions WHERE telegram_update_id=?').get(ctx.update.update_id) as {id:number};
  try {
    const answer=await withTyping(ctx,()=>answerQuestion(question, language, conversation.id, session.id));
    await replyLong(ctx, answer);
  } catch (error) {
    const message=error instanceof Error?error.message:String(error);
    db.prepare("UPDATE research_sessions SET status='failed',answer=?,completed_at=datetime('now') WHERE id=?")
      .run(message.slice(0,1500), session.id);
    await ctx.reply('I could not finish that research request. The local model may be busy — try again in a moment.');
  }
}
bot.command('ask',async ctx=>runResearch(ctx,ctx.match));
bot.command('research',async ctx=>runResearch(ctx,ctx.match));
bot.command('compare',async ctx=>runResearch(ctx,`Compare: ${ctx.match}`));
bot.on('message:text',async ctx=>{
  const text=ctx.message.text.trim();
  if(text.startsWith('/')) return;
  await runResearch(ctx,text);
});

bot.command('language',async ctx=>{
  const value=String(ctx.match).trim().toLowerCase();
  if(!['english','hindi','both'].includes(value)) return void await ctx.reply('Usage: /language english|hindi|both');
  const conversation=getConversation(ctx.from!.id,ctx.chat!.id);
  db.prepare("UPDATE conversations SET language=?,updated_at=datetime('now') WHERE id=?").run(value,conversation.id);
  await ctx.reply(
    value==='hindi'
      ? 'Language set to hindi. Research answers will be in Hindi.'
      : value==='both'
        ? 'Language set to both. Research still answers in English by default (faster). Ask “in Hindi” when you want a Hindi answer. Reports can still use both.'
        : 'Language set to english. Research answers will be English-only.'
  );
});

bot.command('sources',async ctx=>{
  const rows=listSources();
  await replyLong(ctx,rows.map(s=>`#${s.id} ${s.enabled?'🟢':'⚪'} ${s.name} [${s.language}/${s.category}]\nEvery ${s.poll_interval_minutes}m · failures ${s.failure_count}${s.last_error?` · ${s.last_error.slice(0,100)}`:''}`).join('\n\n') || 'No sources configured.');
});


bot.command('source',async ctx=>{
  const match=String(ctx.match).trim().match(/^(enable|disable)\s+(\d+)$/i);
  if(!match) return void await ctx.reply('Usage: /source enable <id> or /source disable <id>');
  const enabled=match[1]!.toLowerCase()==='enable'?1:0;
  const result=db.prepare("UPDATE sources SET enabled=?,next_run_at=CASE WHEN ?=1 THEN datetime('now') ELSE next_run_at END WHERE id=?").run(enabled,enabled,Number(match[2]));
  if(!result.changes) return void await ctx.reply('Source ID not found.');
  addAudit('source_toggled',{sourceId:Number(match[2]),enabled},String(ctx.from!.id));
  await ctx.reply(`Source #${match[2]} ${enabled?'enabled':'disabled'}.`);
});

bot.command('retry',async ctx=>{
  const id=Number(String(ctx.match).trim());
  if(!Number.isInteger(id)||id<=0) return void await ctx.reply('Usage: /retry <job-id>');
  const result=db.prepare("UPDATE jobs SET status='pending',scheduled_at=datetime('now'),max_attempts=attempts+4,last_error=NULL,lease_owner=NULL,lease_until=NULL WHERE id=? AND status='dead_letter'").run(id);
  await ctx.reply(result.changes?`Job #${id} queued for retry.`:'Dead-letter job not found.');
});

bot.command('addsource',async ctx=>{
  const parts=String(ctx.match).split('|').map(x=>x.trim());
  if(parts.length<4) return void await ctx.reply('Usage: /addsource name | https://feed-url | en/hi | category');
  const [name,url,language,category]=parts;
  try {
    const parsed=new URL(url!);
    if(!['http:','https:'].includes(parsed.protocol) || parsed.username || parsed.password || parsed.hostname==='localhost') throw new Error('Only public HTTP/HTTPS URLs are accepted.');
    if(!['en','hi'].includes(language!)) throw new Error('Language must be en or hi.');
    const result=db.prepare(`INSERT INTO sources(name,url,source_type,language,category,reliability_notes,poll_interval_minutes,next_run_at)
      VALUES (?,?, 'rss',?,?, 'User-added; verify source quality and access policy',?,datetime('now'))`).run(name,url,language,category,config.POLL_INTERVAL_MINUTES);
    addAudit('source_added',{sourceId:result.lastInsertRowid,name,url},String(ctx.from!.id));
    await ctx.reply(`Source added: ${name}. It will be tested during the next collection cycle. Check /sources for its status.`);
  } catch(error) { await ctx.reply(`Could not add source: ${error instanceof Error?error.message:String(error)}`); }
});


bot.command('discover',async ctx=>{
  const homepage=String(ctx.match).trim();
  if(!homepage) return void await ctx.reply('Usage: /discover https://example.com — I will inspect its public HTML for advertised RSS/Atom feeds.');
  try {
    const candidates=await discoverFeeds(homepage);
    if(!candidates.length) return void await ctx.reply('No RSS/Atom alternate feeds were advertised on that page. This does not prove the site has no feed.');
    await ctx.reply('Discovered feed candidates (not yet trusted or enabled):\n\n'+candidates.map((x,i)=>`${i+1}. ${x.title}\n${x.type}\n${x.url}`).join('\n\n')+'\n\nAdd a candidate with /addsource name | URL | en/hi | category.');
  } catch(error) { await ctx.reply(`Discovery failed: ${error instanceof Error?error.message:String(error)}`); }
});

bot.command('trends',async ctx=>{
  const rows=db.prepare(`SELECT t.name,
    sum(CASE WHEN a.first_seen_at>=datetime('now','-7 days') THEN 1 ELSE 0 END) current_count,
    sum(CASE WHEN a.first_seen_at<datetime('now','-7 days') THEN 1 ELSE 0 END) previous_count
    FROM article_topics at JOIN topics t ON t.id=at.topic_id JOIN articles a ON a.id=at.article_id
    WHERE a.first_seen_at>=datetime('now','-14 days') GROUP BY t.id ORDER BY current_count DESC LIMIT 10`).all() as any[];
  if(!rows.length) return void await ctx.reply('Not enough categorized articles to calculate trends yet.');
  await replyLong(ctx,'TECHNOLOGY TOPIC ACTIVITY — LAST 7 DAYS VS PREVIOUS 7 DAYS\n\n'+rows.map((x,i)=>{const delta=x.previous_count?Math.round((x.current_count-x.previous_count)/x.previous_count*100):null;return `${i+1}. ${x.name}: ${x.current_count} (previous ${x.previous_count}; ${delta===null?'new':`${delta>0?'+':''}${delta}%`})`;}).join('\n')+'\n\nThis measures collected article volume, not proof of market importance.');
});

bot.command('topics',async ctx=>{
  const rows=db.prepare('SELECT name,description FROM topics WHERE enabled=1 ORDER BY name').all() as any[];
  await ctx.reply(rows.map(x=>`• ${x.name} — ${x.description}`).join('\n') || 'No topics configured.');
});

bot.command('jobs',async ctx=>{
  const rows=db.prepare("SELECT id,type,status,attempts,last_error FROM jobs ORDER BY id DESC LIMIT 12").all() as any[];
  await replyLong(ctx,rows.map(x=>`#${x.id} ${x.type} — ${x.status} (attempt ${x.attempts})${x.last_error?`\n${x.last_error.slice(0,150)}`:''}`).join('\n\n') || 'No jobs yet.');
});

bot.command('timeline',async ctx=>{
  const q=String(ctx.match).trim(); if(!q) return void await ctx.reply('Usage: /timeline <topic>');
  const rows=searchArticles(q,15);
  if(!rows.length) return void await ctx.reply('No matching collected history found.');
  await ctx.reply(rows.map((x:any)=>`${x.published_at??'Date unknown'} — ${x.title}\n${x.canonical_url}`).join('\n\n').slice(0,3900),{link_preview_options:{is_disabled:true}});
});


const sleep=(ms:number)=>new Promise(resolve=>setTimeout(resolve,ms));

function getPollingOffset() {
  return Number((db.prepare("SELECT value FROM app_settings WHERE key='telegram_offset'").get() as any)?.value ?? 0);
}

function persistUpdate(update:any) {
  const nowOffset=update.update_id+1;
  const tx=db.transaction(()=>{
    db.prepare("INSERT OR IGNORE INTO telegram_inbox(update_id,payload,status) VALUES (?,?, 'received')")
      .run(update.update_id,JSON.stringify(update));
    db.prepare("INSERT INTO app_settings(key,value,updated_at) VALUES ('telegram_offset',?,datetime('now')) ON CONFLICT(key) DO UPDATE SET value=CASE WHEN CAST(value AS INTEGER)<CAST(excluded.value AS INTEGER) THEN excluded.value ELSE value END,updated_at=datetime('now')")
      .run(String(nowOffset));
    const row=db.prepare('SELECT status FROM telegram_inbox WHERE update_id=?').get(update.update_id) as {status:string};
    return row.status;
  });
  return tx();
}

async function processPersistedUpdate(update:any) {
  const id=Number(update.update_id);
  const row=db.prepare('SELECT status,attempts FROM telegram_inbox WHERE update_id=?').get(id) as {status:string;attempts:number}|undefined;
  if(!row || row.status==='processed') return;
  db.prepare("UPDATE telegram_inbox SET status='processing',attempts=attempts+1,next_retry_at=NULL WHERE update_id=?").run(id);
  try {
    await bot.handleUpdate(update);
    db.prepare("UPDATE telegram_inbox SET status='processed',processed_at=datetime('now'),error=NULL WHERE update_id=?").run(id);
  } catch(error) {
    const message=error instanceof Error?error.message:String(error);
    db.prepare("UPDATE telegram_inbox SET status='failed',error=?,next_retry_at=datetime('now','+' || min(60,(1 << min(attempts,6))) || ' minutes') WHERE update_id=?").run(message.slice(0,1000),id);
    console.error(`[telegram] update ${id} failed; retained in local inbox`,error);
  }
}

async function replayInbox() {
  const pending=db.prepare("SELECT update_id,payload FROM telegram_inbox WHERE status IN ('received','processing','failed') AND attempts<6 AND (next_retry_at IS NULL OR next_retry_at<=datetime('now')) ORDER BY update_id LIMIT 100").all() as {update_id:number;payload:string}[];
  for(const row of pending) {
    try { await processPersistedUpdate(JSON.parse(row.payload)); }
    catch(error) { console.error('[telegram] inbox replay failure',row.update_id,error); }
  }
}

export async function startBot(signal:AbortSignal) {
  let initialized=false;
  while(!signal.aborted) {
    try {
      if(!initialized) {
        await bot.api.deleteWebhook({drop_pending_updates:false});
        await bot.init();
        initialized=true;
        console.log('Telegram bot initialized for local long polling.');
        await replayInbox();
      }
      const offset=getPollingOffset();
      const updates=await bot.api.getUpdates({offset,timeout:15,allowed_updates:['message','callback_query']});
      db.prepare("INSERT INTO app_settings(key,value,updated_at) VALUES ('telegram_last_poll_at',?,datetime('now')) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=datetime('now')").run(new Date().toISOString());
      db.prepare("DELETE FROM app_settings WHERE key='telegram_last_error'").run();
      for(const update of updates) {
        if(signal.aborted) break;
        try {
          // Persist the update and next offset atomically before processing it.
          // A DB failure leaves the offset unchanged, so Telegram will return it again.
          persistUpdate(update);
          await processPersistedUpdate(update);
        } catch(error) {
          console.error('[telegram] update could not be durably processed; it remains recoverable',error);
          break;
        }
      }
      await replayInbox();
    } catch(error) {
      if(signal.aborted) break;
      const message=error instanceof Error?error.message:String(error);
      console.error('[telegram] connection/polling failed; local collection continues and Telegram will retry',error);
      try { db.prepare("INSERT INTO app_settings(key,value,updated_at) VALUES ('telegram_last_error',?,datetime('now')) ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=datetime('now')").run(message.slice(0,1000)); } catch {}
      initialized=false;
      await sleep(5000);
    }
  }
  console.log('[telegram] long polling stopped.');
}
