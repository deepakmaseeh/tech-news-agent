import { InlineKeyboard } from 'grammy';
import type { Bot } from 'grammy';
import type { Language } from './types.js';
import { isIP } from 'node:net';
import { isPrivateIp } from './url-utils.js';

export interface NewsCardArticle {
  id: number;
  title: string;
  summary: string | null;
  summary_en?: string | null;
  summary_hi?: string | null;
  canonical_url: string;
  image_url?: string | null;
  published_at?: string | null;
  source_name: string;
  category?: string;
  importance?: number;
  source_count?: number;
}

export function escapeHtml(value: unknown): string {
  return String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

export function safeHttpsImage(raw: string | null | undefined): string | null {
  if (!raw) return null;
  try {
    const url = new URL(raw);
    const hostname = url.hostname.replace(/^\[|\]$/g, '');
    if (url.protocol !== 'https:' || url.username || url.password || !url.hostname || url.hostname === 'localhost' || url.hostname.endsWith('.local')) return null;
    if (isIP(hostname) && isPrivateIp(hostname)) return null;
    return url.toString();
  } catch { return null; }
}

function short(value: string, max: number): string {
  const clean = value.replace(/\s+/g, ' ').trim();
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, max - 1);
  const boundary = cut.lastIndexOf(' ');
  return `${cut.slice(0, boundary > max * 0.65 ? boundary : cut.length).trimEnd()}…`;
}

export function relativePublishedTime(value: string | null | undefined, now = Date.now()): string {
  if (!value) return 'date unavailable';
  const timestamp = Date.parse(value);
  if (!Number.isFinite(timestamp)) return 'date unavailable';
  const minutes = Math.round((timestamp - now) / 60_000);
  const absolute = Math.abs(minutes);
  if (absolute < 60) return minutes <= 0 ? `${absolute}m ago` : `in ${minutes}m`;
  const hours = Math.round(minutes / 60);
  if (Math.abs(hours) < 24) return hours <= 0 ? `${Math.abs(hours)}h ago` : `in ${hours}h`;
  const days = Math.round(hours / 24);
  return days <= 0 ? `${Math.abs(days)}d ago` : `in ${days}d`;
}

export function buildArticleCardCaption(article: NewsCardArticle, language: Language, maxLength = 1024): string {
  const title = short(article.title || 'Untitled article', 180);
  const meta = [article.source_name, relativePublishedTime(article.published_at), article.source_count && article.source_count > 1 ? `${article.source_count} sources` : null, article.category].filter(Boolean).join(' · ');
  const en = article.summary_en?.trim() || article.summary?.trim() || 'Summary is not available yet.';
  const hi = article.summary_hi?.trim() || '';
  // Hindi block only when requested and a Hindi summary exists (avoids empty/placeholder translation spam).
  const includeEn = language !== 'hindi';
  const includeHi = language === 'hindi' || (language === 'both' && Boolean(hi));
  let enLimit = language === 'both' ? 250 : 620;
  let hiLimit = language === 'both' ? 250 : 620;
  const build = () => [
    `<b>${escapeHtml(title)}</b>`,
    `<i>${escapeHtml(meta)}</i>`,
    article.importance !== undefined && article.importance >= 4 ? '<b>BREAKING · SOURCE REPORTED</b>' : '',
    includeEn ? `<b>EN</b> ${escapeHtml(short(en, enLimit))}` : '',
    includeHi ? `<b>हिन्दी</b> ${escapeHtml(short(hi, hiLimit))}` : ''
  ].filter(Boolean).join('\n\n');
  let caption = build();
  while (caption.length > maxLength && (enLimit > 80 || hiLimit > 80)) {
    if (language === 'both') { enLimit = Math.max(80, enLimit - 25); hiLimit = Math.max(80, hiLimit - 25); }
    else if (includeEn) enLimit = Math.max(80, enLimit - 40);
    else hiLimit = Math.max(80, hiLimit - 40);
    caption = build();
  }
  if (caption.length > maxLength) caption = `${escapeHtml(short(article.title, 120))}\n${escapeHtml(short(article.source_name, 80))}`.slice(0, maxLength);
  return caption;
}

export async function sendArticleCard(bot: {api: Bot['api']}, chatId: number, article: NewsCardArticle, language: Language, researchCallback = true): Promise<void> {
  const caption = buildArticleCardCaption(article, language, 1024);
  const keyboard = new InlineKeyboard().url('Open article', article.canonical_url);
  if (researchCallback) keyboard.text('Research this story', `research:${article.id}`);
  const image = safeHttpsImage(article.image_url);
  if (image) {
    try {
      await bot.api.sendPhoto(chatId, image, { caption, parse_mode: 'HTML', reply_markup: keyboard });
      return;
    } catch (error) {
      console.warn(`[telegram] article image unavailable for article ${article.id}; falling back to link preview`, error);
    }
  }
  const text = `${caption}\n\n<a href="${escapeHtml(article.canonical_url)}">Read full story</a>`;
  await bot.api.sendMessage(chatId, text, {
    parse_mode: 'HTML',
    reply_markup: keyboard,
    link_preview_options: { is_disabled: false, url: article.canonical_url }
  });
}
