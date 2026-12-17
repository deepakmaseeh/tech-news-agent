import Database from 'better-sqlite3';
import { readFileSync } from 'node:fs';

const env = Object.fromEntries(
  readFileSync('.env', 'utf8')
    .split(/\r?\n/)
    .filter((l) => l && !l.startsWith('#'))
    .map((l) => {
      const i = l.indexOf('=');
      return [l.slice(0, i), l.slice(i + 1)];
    })
);
const token = env.TELEGRAM_BOT_TOKEN;
const chatId = Number(env.TELEGRAM_ALLOWED_USER_ID);
const db = new Database('data/agent.db', { readonly: true, fileMustExist: true });

const results = [];
const ok = (name, detail) => results.push({ name, ok: true, detail });
const fail = (name, detail) => results.push({ name, ok: false, detail });

try {
  const me = await fetch(`https://api.telegram.org/bot${token}/getMe`).then((r) => r.json());
  if (me.ok) ok('telegram_bot', `@${me.result.username}`);
  else fail('telegram_bot', JSON.stringify(me));
} catch (e) {
  fail('telegram_bot', String(e));
}

try {
  const o = await fetch('http://127.0.0.1:11434/api/tags').then((r) => r.json());
  const models = (o.models || []).map((m) => m.name);
  ok(
    'ollama',
    models.includes(env.OLLAMA_MODEL)
      ? `model present: ${env.OLLAMA_MODEL}`
      : `connected; model missing: ${env.OLLAMA_MODEL}; have=${models.join(',')}`
  );
} catch (e) {
  fail('ollama', String(e));
}

const stats = {
  sources: db.prepare('SELECT count(*) n FROM sources').get().n,
  enabled: db.prepare('SELECT count(*) n FROM sources WHERE enabled=1').get().n,
  articles: db.prepare('SELECT count(*) n FROM articles').get().n,
  events: db.prepare('SELECT count(*) n FROM events').get().n,
  topics: db.prepare('SELECT count(*) n FROM topics WHERE enabled=1').get().n,
  jobs: db.prepare('SELECT count(*) n FROM jobs').get().n,
  pending: db.prepare("SELECT count(*) n FROM jobs WHERE status='pending'").get().n,
  failed: db.prepare("SELECT count(*) n FROM jobs WHERE status='dead_letter'").get().n,
  withEnHi: db.prepare('SELECT count(*) n FROM articles WHERE summary_en IS NOT NULL AND summary_hi IS NOT NULL').get().n,
  withImage: db.prepare('SELECT count(*) n FROM articles WHERE image_url IS NOT NULL').get().n,
};
ok('db_stats', JSON.stringify(stats));

const sources = db.prepare('SELECT id,name,enabled,failure_count FROM sources ORDER BY id').all();
ok('/sources', `${sources.length} sources; failures=${sources.filter((s) => s.failure_count > 0).length}`);

const topics = db.prepare('SELECT name FROM topics WHERE enabled=1').all();
ok('/topics', topics.map((t) => t.name).join('; ') || 'empty');

const jobs = db.prepare('SELECT id,type,status FROM jobs ORDER BY id DESC LIMIT 5').all();
ok('/jobs', jobs.length ? jobs.map((j) => `#${j.id} ${j.type}/${j.status}`).join(', ') : 'no jobs yet');

const latest = db
  .prepare(`SELECT a.id,a.title,a.summary_en,a.summary_hi,a.image_url,a.category,a.importance,s.name source_name
  FROM articles a JOIN sources s ON s.id=a.source_id
  WHERE a.event_id IS NULL OR a.id=(SELECT a2.id FROM articles a2 WHERE a2.event_id=a.event_id ORDER BY a2.importance DESC,a2.first_seen_at DESC LIMIT 1)
  ORDER BY a.first_seen_at DESC LIMIT 5`)
  .all();
ok('/latest', latest.length ? latest.map((a) => `#${a.id} ${(a.title || '').slice(0, 50)}`).join(' | ') : 'NO ARTICLES YET');

const poll = db.prepare("SELECT value FROM app_settings WHERE key='telegram_last_poll_at'").get();
const terr = db.prepare("SELECT value FROM app_settings WHERE key='telegram_last_error'").get();
ok('/status_poll', `last_poll=${poll?.value || 'none'}; err=${terr?.value || 'none'}`);

const conv = db.prepare('SELECT language FROM conversations WHERE telegram_user_id=?').get(chatId);
ok('/language', `current=${conv?.language || 'none'}`);

try {
  const fts = db.prepare('SELECT count(*) n FROM article_search').get();
  ok('/timeline_fts', `search rows=${fts.n}`);
} catch (e) {
  fail('/timeline_fts', String(e));
}

try {
  const html = await fetch('https://blog.cloudflare.com/', {
    signal: AbortSignal.timeout(15000),
    headers: { 'user-agent': 'TechNewsAgentSmoke/1.0' },
  }).then((r) => r.text());
  const hasFeed = /type=["']application\/(rss|atom)\+xml["']/i.test(html);
  ok(
    '/discover_capability',
    hasFeed ? 'found rss/atom link tags on cloudflare blog' : 'page fetched; no obvious alternate feed tags'
  );
} catch (e) {
  fail('/discover_capability', String(e));
}

// Command registration checklist (code-level — handlers exist in telegram.ts)
const commands = [
  'start',
  'help',
  'status',
  'latest',
  'briefing',
  'research',
  'ask',
  'compare',
  'timeline',
  'sources',
  'source',
  'retry',
  'addsource',
  'topics',
  'trends',
  'discover',
  'jobs',
  'language',
];
const telegramSrc = readFileSync('src/telegram.ts', 'utf8');
for (const cmd of commands) {
  if (telegramSrc.includes(`bot.command('${cmd}'`)) ok(`handler_/${cmd}`, 'registered');
  else fail(`handler_/${cmd}`, 'missing in telegram.ts');
}
if (telegramSrc.includes("bot.callbackQuery(/^research:(\\d+)$/")) ok('handler_research_button', 'registered');
else fail('handler_research_button', 'missing');

let translationDemo = null;
const sample = db
  .prepare('SELECT id,title,summary,summary_en,summary_hi,content FROM articles ORDER BY id DESC LIMIT 1')
  .get();
if (sample) {
  if (sample.summary_en && sample.summary_hi) {
    translationDemo = {
      mode: 'cached',
      id: sample.id,
      title: sample.title,
      en: sample.summary_en,
      hi: sample.summary_hi,
    };
    ok('translation', `cached summaries on article #${sample.id}`);
  } else {
    ok(
      'translation',
      `article #${sample.id} exists but EN/HI summaries not generated yet (summarize_article jobs pending)`
    );
  }
} else {
  fail('translation', 'no articles collected yet — bilingual cards cannot be demonstrated until feeds succeed');
}

// Live translation smoke with Ollama if we have article text but no summaries
if (sample && !(sample.summary_en && sample.summary_hi)) {
  try {
    const evidence = String(sample.content || sample.summary || sample.title).slice(0, 2500);
    const prompt = `Write two concise faithful news summaries. Return ONLY JSON with keys summary_en and summary_hi. Keep product names in Latin script inside Hindi. TITLE: ${sample.title}\nTEXT: ${evidence}`;
    const gen = await fetch('http://127.0.0.1:11434/api/generate', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        model: env.OLLAMA_MODEL,
        prompt,
        stream: false,
        format: 'json',
        options: { temperature: 0.2 },
      }),
    }).then((r) => r.json());
    const parsed = JSON.parse(gen.response || '{}');
    if (parsed.summary_en && parsed.summary_hi) {
      translationDemo = {
        mode: 'live_ollama_smoke',
        id: sample.id,
        title: sample.title,
        en: parsed.summary_en,
        hi: parsed.summary_hi,
      };
      ok('translation_live', 'Ollama produced EN+HI summaries for smoke test (not written to DB)');
    } else {
      fail('translation_live', `unexpected response: ${String(gen.response || '').slice(0, 200)}`);
    }
  } catch (e) {
    fail('translation_live', String(e));
  }
}

db.close();

const failed = results.filter((r) => !r.ok);
const report = {
  summary: failed.length ? 'SOME CHECKS FAILED' : 'CORE CHECKS PASSED',
  failedCount: failed.length,
  results,
  stats,
  translationDemo,
  note: 'Slash commands must be sent from your Telegram account. This verifies bot/API/DB/handler registration and the query paths those commands use.',
};
console.log(JSON.stringify(report, null, 2));

const lines = [
  'Tech News Agent — command verification',
  report.summary,
  '',
  ...results.map((r) => `${r.ok ? 'OK' : 'FAIL'} ${r.name}: ${r.detail}`),
  '',
  `Articles: ${stats.articles} | With EN+HI: ${stats.withEnHi} | With image: ${stats.withImage}`,
  `Sources enabled: ${stats.enabled}/${stats.sources} | Jobs pending: ${stats.pending} dead: ${stats.failed}`,
];
if (translationDemo) {
  lines.push(
    '',
    `Translation sample #${translationDemo.id} (${translationDemo.mode})`,
    `EN: ${String(translationDemo.en).slice(0, 220)}`,
    `HI: ${String(translationDemo.hi).slice(0, 220)}`
  );
}
const text = lines.join('\n').slice(0, 3900);
const sent = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ chat_id: chatId, text }),
}).then((r) => r.json());
console.log('telegram_notify', sent.ok ? 'sent' : JSON.stringify(sent));
process.exit(failed.length ? 1 : 0);
