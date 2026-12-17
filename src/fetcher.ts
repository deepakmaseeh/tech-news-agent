import Parser from 'rss-parser';
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';
import { JSDOM } from 'jsdom';
import { Readability } from '@mozilla/readability';
import robotsParser from 'robots-parser';
import { createHash } from 'node:crypto';
import { db, addAudit } from './db.js';
import { config } from './config.js';
import type { SourceRecord } from './types.js';
import { isPrivateIp, normalizeUrl, cleanText } from './url-utils.js';

const USER_AGENT='LocalTechnologyIntelligenceAgent';
const robotsCache=new Map<string,{expiresAt:number;allowed:(url:string)=>boolean}>();
const parser = new Parser({
  timeout: config.REQUEST_TIMEOUT_MS,
  customFields: { item: ['content:encoded', 'dc:creator', 'media:content', 'media:thumbnail', 'itunes:image', 'image'] }
});

async function validatePublicUrl(raw: string): Promise<URL> {
  const url = new URL(raw);
  if (!['http:', 'https:'].includes(url.protocol)) throw new Error('Only HTTP and HTTPS sources are allowed.');
  if (url.username || url.password) throw new Error('Credentials in source URLs are not allowed.');
  const hostname = url.hostname.replace(/^\[|\]$/g,'');
  if (hostname === 'localhost' || hostname.endsWith('.localhost') || hostname.endsWith('.local')) throw new Error('Local destinations are blocked.');
  if (isIP(hostname)) {
    if (isPrivateIp(hostname)) throw new Error('Private or special-use IP destinations are blocked.');
  } else {
    const addresses = await lookup(hostname, { all: true, verbatim: true });
    if (!addresses.length || addresses.some(x => isPrivateIp(x.address))) throw new Error('Source resolves to a private or special-use address.');
  }
  return url;
}

async function safeFetch(rawUrl: string, headers: Record<string,string> = {}) {
  let current = rawUrl;
  for (let redirects = 0; redirects <= 4; redirects++) {
    const url = await validatePublicUrl(current);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), config.REQUEST_TIMEOUT_MS);
    try {
      const response = await fetch(url, {
        headers: { 'user-agent': `${USER_AGENT}/1.0 (+local personal research tool)`, accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml, text/html, */*', ...headers },
        redirect: 'manual', signal: controller.signal
      });
      if ([301,302,303,307,308].includes(response.status)) {
        const location = response.headers.get('location');
        if (!location) throw new Error('Redirect without Location header.');
        if (redirects === 4) throw new Error('Too many redirects.');
        current = new URL(location, url).toString();
        continue;
      }
      const length = Number(response.headers.get('content-length') ?? 0);
      if (length > config.MAX_RESPONSE_BYTES) throw new Error('Response exceeds configured size limit.');
      if (!response.body) throw new Error('Response has no body.');
      const reader=response.body.getReader();
      const chunks:Uint8Array[]=[]; let total=0;
      while(true) {
        const {done,value}=await reader.read(); if(done) break;
        total+=value.byteLength;
        if(total>config.MAX_RESPONSE_BYTES) { await reader.cancel(); throw new Error('Response exceeds configured size limit.'); }
        chunks.push(value);
      }
      const text=Buffer.concat(chunks.map(x=>Buffer.from(x))).toString('utf8');
      return { response, text, url: url.toString() };
    } finally { clearTimeout(timer); }
  }
  throw new Error('Fetch failed after redirects.');
}

async function isAllowedByRobots(rawUrl:string):Promise<boolean> {
  const target=new URL(rawUrl);
  const origin=target.origin;
  const cached=robotsCache.get(origin);
  if(cached && cached.expiresAt>Date.now()) return cached.allowed(rawUrl);
  try {
    const robotsUrl=`${origin}/robots.txt`;
    const {response,text}=await safeFetch(robotsUrl);
    if(response.status===404) { robotsCache.set(origin,{expiresAt:Date.now()+6*60*60_000,allowed:()=>true}); return true; }
    if(!response.ok) { robotsCache.set(origin,{expiresAt:Date.now()+10*60_000,allowed:()=>false}); return false; }
    const rules=robotsParser(robotsUrl,text);
    const allowed=(url:string)=>rules.isAllowed(url,USER_AGENT)!==false;
    robotsCache.set(origin,{expiresAt:Date.now()+6*60*60_000,allowed});
    return allowed(rawUrl);
  } catch {
    // Fail closed for page extraction when robots policy cannot be checked.
    robotsCache.set(origin,{expiresAt:Date.now()+5*60_000,allowed:()=>false});
    return false;
  }
}

function imageCandidate(value: unknown, baseUrl: string): string | null {
  const raw = typeof value === 'string' ? value : value && typeof value === 'object' ? String((value as any).url ?? (value as any).href ?? '') : '';
  if (!raw || /^data:/i.test(raw)) return null;
  try {
    const url = new URL(raw, baseUrl);
    if (url.protocol !== 'https:' || url.username || url.password || /favicon|sprite|1x1|pixel|tracking/i.test(url.pathname)) return null;
    return url.toString();
  } catch { return null; }
}

async function validatedImageCandidate(value: unknown, baseUrl: string): Promise<string | null> {
  const candidate = imageCandidate(value, baseUrl);
  if (!candidate) return null;
  try { await validatePublicUrl(candidate); return candidate; } catch { return null; }
}

async function extractArticle(url: string): Promise<{content:string|null;imageUrl:string|null}> {
  try {
    if(!(await isAllowedByRobots(url))) return {content:null,imageUrl:null};
    const { response, text } = await safeFetch(url);
    if (!response.ok || !response.headers.get('content-type')?.toLowerCase().includes('text/html')) return {content:null,imageUrl:null};
    const dom = new JSDOM(text, { url });
    const document = dom.window.document;
    const metaImage = document.querySelector('meta[property="og:image"]')?.getAttribute('content')
      ?? document.querySelector('meta[name="twitter:image"]')?.getAttribute('content')
      ?? document.querySelector('meta[property="og:image:secure_url"]')?.getAttribute('content');
    let imageUrl = await validatedImageCandidate(metaImage, url);
    if (!imageUrl) {
      const firstImage = [...document.querySelectorAll('article img, main img, img')]
        .map(img => img.getAttribute('src') ?? img.getAttribute('data-src') ?? img.getAttribute('data-lazy-src'))
        .find(Boolean);
      imageUrl = await validatedImageCandidate(firstImage, url);
    }
    const article = new Readability(document).parse();
    const content = article?.textContent?.trim();
    return {content:content ? content.slice(0,30000) : cleanText(text).slice(0,12000),imageUrl};
  } catch { return {content:null,imageUrl:null}; }
}

async function rssImage(item: any, baseUrl: string): Promise<string|null> {
  const candidates: unknown[] = [];
  if (item.enclosure?.type?.toLowerCase?.().startsWith('image/')) candidates.push(item.enclosure.url);
  else if (item.enclosure?.url && /\.(png|jpe?g|webp|gif)(?:[?#]|$)/i.test(item.enclosure.url)) candidates.push(item.enclosure.url);
  candidates.push(item.image?.url ?? item.image, item['itunes:image']?.href ?? item['itunes:image']);
  const mediaContent = item['media:content'];
  if (Array.isArray(mediaContent)) candidates.push(...mediaContent.filter((x:any)=>!x.type || String(x.type).startsWith('image/')));
  else if (mediaContent) candidates.push(mediaContent);
  const mediaThumbnail = item['media:thumbnail'];
  if (Array.isArray(mediaThumbnail)) candidates.push(...mediaThumbnail);
  else if (mediaThumbnail) candidates.push(mediaThumbnail);
  const html = String(item['content:encoded'] ?? item.content ?? item.summary ?? '');
  const htmlImage = html.match(/<img\b[^>]*\b(?:src|data-src)=["']([^"']+)["']/i)?.[1];
  if (htmlImage) candidates.push(htmlImage);
  for (const candidate of candidates) {
    const image = await validatedImageCandidate(candidate, baseUrl);
    if (image) return image;
  }
  return null;
}

function sha(value: string) { return createHash('sha256').update(value.toLowerCase().replace(/\s+/g,' ').trim()).digest('hex'); }

async function fetchSourceUnlocked(source: SourceRecord) {
  const started = new Date().toISOString();
  const run = db.prepare("INSERT INTO fetch_runs(source_id,started_at,status) VALUES (?,?,'running')").run(source.id,started);
  const headers: Record<string,string> = {};
  if (source.etag) headers['if-none-match'] = source.etag;
  if (source.last_modified) headers['if-modified-since'] = source.last_modified;
  try {
    const { response, text } = await safeFetch(source.url,headers);
    if (response.status === 304) {
      db.prepare("UPDATE sources SET last_fetched_at=?,next_run_at=datetime('now', '+' || poll_interval_minutes || ' minutes'),failure_count=0,last_error=NULL WHERE id=?").run(new Date().toISOString(),source.id);
      db.prepare("UPDATE fetch_runs SET finished_at=?,status='unchanged',status_code=304 WHERE id=?").run(new Date().toISOString(),run.lastInsertRowid);
      return { found:0, added:0, unchanged:true };
    }
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const feed = await parser.parseString(text);
    let added = 0;
    const items = (feed.items ?? []).slice(0,50);
    const prepared: any[] = [];
    let extractionAttempts=0;
    for (const item of items) {
      let rawContent = String((item as any)['content:encoded'] ?? item.content ?? item.contentSnippet ?? item.summary ?? '');
      const itemUrl=item.link ? new URL(item.link,source.url).toString() : null;
      let imageUrl=await rssImage(item,source.url);
      if (itemUrl && extractionAttempts < 4 && (cleanText(rawContent).length < 180 || !imageUrl)) {
        extractionAttempts++;
        const extracted = await extractArticle(itemUrl);
        if (extracted.content && cleanText(rawContent).length < 180) { rawContent = extracted.content; (item as any).__extracted = true; }
        if (!imageUrl) imageUrl=extracted.imageUrl;
      }
      prepared.push({ item, rawContent, imageUrl, extracted: Boolean((item as any).__extracted) });
    }
    const insert = db.prepare(`INSERT OR IGNORE INTO articles(source_id,canonical_url,title,summary,content,language,published_at,category,content_hash,importance,image_url)
      VALUES (@sourceId,@url,@title,@summary,@content,@language,@published,@category,@hash,@importance,@imageUrl)`);
    const version = db.prepare('INSERT OR IGNORE INTO article_versions(article_id,content_hash,content) VALUES (?,?,?)');
    const sourceLink=db.prepare('INSERT OR IGNORE INTO article_sources(article_id,source_id,source_url) VALUES (?,?,?)');
    const tx = db.transaction((rows: any[]) => {
      for (const preparedItem of rows) {
        const item = preparedItem.item;
        const rawUrl = item.link;
        if (!rawUrl) continue;
        let url: string;
        try { url = normalizeUrl(new URL(rawUrl,source.url).toString()); } catch { continue; }
        const title = cleanText(String(item.title ?? 'Untitled')).slice(0,500);
        if (!title) continue;
        const feedContent = String(preparedItem.rawContent ?? '');
        const summary = cleanText(String(item.contentSnippet ?? item.summary ?? feedContent)).slice(0,4000);
        const content = cleanText(feedContent).slice(0,30000) || summary;
        const language = /[\u0900-\u097F]/.test(`${title} ${summary}`) ? 'hi' : source.language;
        const hash = sha(`${title} ${content}`);
        const signal = `${title} ${summary}`.toLowerCase();
        const importance = /critical vulnerability|zero.day|actively exploited|security advisory|security alert|known exploited vulnerabilities|adds.*vulnerabilities|ransomware|cve-\d|major release|new flagship model|model released|launches.*gpu|重大|गंभीर सुरक्षा|नया मॉडल जारी/i.test(signal) ? 4 : /launch|release|announces|introduces|benchmark|research paper|update|अपडेट|लॉन्च|रिलीज/i.test(signal) ? 3 : 1;
        const result = insert.run({ sourceId:source.id,url,title,summary,content,language,published:item.isoDate ?? item.pubDate ?? null,category:source.category,hash,importance,imageUrl:preparedItem.imageUrl });
        if (result.changes) {
          const id = Number(result.lastInsertRowid);
          version.run(id,hash,content);
          sourceLink.run(id,source.id,url);
          added++;
        } else {
          const existing=db.prepare('SELECT id,content_hash FROM articles WHERE canonical_url=?').get(url) as {id:number;content_hash:string}|undefined;
          if(existing) { sourceLink.run(existing.id,source.id,url); if(preparedItem.imageUrl) db.prepare('UPDATE articles SET image_url=coalesce(image_url,?) WHERE id=?').run(preparedItem.imageUrl,existing.id); }
          if(existing && existing.content_hash!==hash) {
            db.prepare(`UPDATE articles SET title=?,summary=?,content=?,language=?,published_at=coalesce(?,published_at),content_hash=?,updated_at=datetime('now'),importance=max(importance,?),image_url=coalesce(?,image_url) WHERE id=?`)
              .run(title,summary,content,language,item.isoDate ?? item.pubDate ?? null,hash,importance,preparedItem.imageUrl,existing.id);
            version.run(existing.id,hash,content);
          }
        }
      }
    });
    tx(prepared);
    db.prepare(`UPDATE sources SET last_fetched_at=?,next_run_at=datetime('now', '+' || poll_interval_minutes || ' minutes'),
      etag=?,last_modified=?,failure_count=0,last_error=NULL WHERE id=?`)
      .run(new Date().toISOString(),response.headers.get('etag'),response.headers.get('last-modified'),source.id);
    db.prepare("UPDATE fetch_runs SET finished_at=?,status='success',status_code=?,items_found=?,items_new=? WHERE id=?")
      .run(new Date().toISOString(),response.status,items.length,added,run.lastInsertRowid);
    addAudit('source_fetch_success',{sourceId:source.id,items:items.length,added});
    return { found:items.length, added, unchanged:false };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    db.prepare(`UPDATE sources SET failure_count=failure_count+1,last_error=?,next_run_at=datetime('now', '+' || min(360, (2 << min(failure_count,7))) || ' minutes') WHERE id=?`).run(message.slice(0,1000),source.id);
    db.prepare("UPDATE fetch_runs SET finished_at=?,status='failed',error=? WHERE id=?").run(new Date().toISOString(),message.slice(0,1000),run.lastInsertRowid);
    addAudit('source_fetch_failed',{sourceId:source.id,error:message});
    throw error;
  }
}


const hostLocks=new Map<string,Promise<void>>();
export async function fetchSource(source:SourceRecord) {
  const host=new URL(source.url).host.toLowerCase();
  const previous=hostLocks.get(host) ?? Promise.resolve();
  let release!:()=>void;
  const gate=new Promise<void>(resolve=>{release=resolve;});
  const chain=previous.then(()=>gate);
  hostLocks.set(host,chain);
  await previous;
  try { return await fetchSourceUnlocked(source); }
  finally { release(); if(hostLocks.get(host)===chain) hostLocks.delete(host); }
}

export async function fetchDueSources() {
  const sources = db.prepare("SELECT * FROM sources WHERE enabled=1 AND (next_run_at IS NULL OR next_run_at <= datetime('now')) ORDER BY category LIMIT ?").all(config.MAX_CONCURRENT_FETCHES) as SourceRecord[];
  const results = await Promise.allSettled(sources.map(fetchSource));
  return results.map((r,i)=>({source:sources[i]?.name,status:r.status,result:r.status==='fulfilled'?r.value:String(r.reason)}));
}


export async function discoverFeeds(homepage: string) {
  if(!(await isAllowedByRobots(homepage))) throw new Error('The site robots.txt policy does not allow this discovery fetch.');
  const { response, text, url } = await safeFetch(homepage);
  if (!response.ok) throw new Error(`Homepage returned HTTP ${response.status}`);
  const links = [...text.matchAll(/<link\b[^>]*>/gi)].map(m=>m[0]);
  const candidates: {url:string;type:string;title:string}[] = [];
  for (const tag of links) {
    if (!/alternate/i.test(tag) || !/(rss|atom|xml)/i.test(tag)) continue;
    const href=tag.match(/href\s*=\s*["']([^"']+)["']/i)?.[1];
    const type=tag.match(/type\s*=\s*["']([^"']+)["']/i)?.[1] ?? 'application/rss+xml';
    if (!href) continue;
    try {
      const candidate=new URL(href,url).toString();
      await validatePublicUrl(candidate);
      candidates.push({url:candidate,type,title:tag.match(/title\s*=\s*["']([^"']+)["']/i)?.[1] ?? new URL(candidate).hostname});
    } catch {}
  }
  return [...new Map(candidates.map(x=>[x.url,x])).values()].slice(0,10);
}
