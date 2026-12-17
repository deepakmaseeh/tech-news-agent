import type { Bot } from 'grammy';
import { escapeHtml, sendArticleCard, type NewsCardArticle } from './news-card.js';
import type { Language } from './types.js';
import type { ReportStory } from './report.js';

const TELEGRAM_LIMIT = 3900;
const MAX_VISUAL_CARDS = 5;

/** Split HTML report into Telegram-safe sequential parts at section boundaries. */
export function splitTelegramHtml(html: string, limit = TELEGRAM_LIMIT): string[] {
  const text = html.trim();
  if (!text) return [];
  if (text.length <= limit) return [text];

  const parts: string[] = [];
  let remaining = text;
  while (remaining.length > limit) {
    const window = remaining.slice(0, limit);
    let cut = findSafeCut(window);
    if (cut < limit * 0.4) cut = hardCutAvoidingTags(window);
    const chunk = remaining.slice(0, cut).trimEnd();
    remaining = remaining.slice(cut).trimStart();
    parts.push(chunk);
  }
  if (remaining) parts.push(remaining);
  return parts.map((part, index) => {
    if (parts.length === 1) return part;
    return `<b>Part ${index + 1}/${parts.length}</b>\n\n${part}`;
  });
}

function findSafeCut(window: string): number {
  const markers = ['\n\n<b>', '\n\n• ', '\n\n—', '\n\n'];
  for (const marker of markers) {
    const idx = window.lastIndexOf(marker);
    if (idx > window.length * 0.45) return idx;
  }
  return avoidSplittingUrl(window);
}

function avoidSplittingUrl(window: string): number {
  const http = window.lastIndexOf('http');
  if (http > window.length * 0.7) {
    const before = window.lastIndexOf('\n', http);
    if (before > window.length * 0.4) return before;
  }
  return hardCutAvoidingTags(window);
}

function hardCutAvoidingTags(window: string): number {
  const open = window.lastIndexOf('<');
  const close = window.lastIndexOf('>');
  if (open > close) return Math.max(1, open);
  const space = window.lastIndexOf(' ');
  return space > window.length * 0.5 ? space : window.length;
}

export async function deliverHtmlReport(
  bot: Bot,
  chatId: number,
  html: string,
  options?: { disablePreview?: boolean }
): Promise<{ parts: number }> {
  const parts = splitTelegramHtml(html);
  for (const part of parts) {
    let attempt = 0;
    while (true) {
      try {
        await bot.api.sendMessage(chatId, part, {
          parse_mode: 'HTML',
          link_preview_options: { is_disabled: options?.disablePreview ?? true },
        });
        break;
      } catch (error) {
        attempt += 1;
        const message = error instanceof Error ? error.message : String(error);
        if (attempt >= 3 || !/retry|timeout|429|FLOOD/i.test(message)) throw error;
        await new Promise((r) => setTimeout(r, 1000 * attempt * attempt));
      }
    }
    if (parts.length > 1) await new Promise((r) => setTimeout(r, 350));
  }
  return { parts: parts.length };
}

function storyToCard(story: ReportStory): NewsCardArticle {
  return {
    id: story.articleId ?? story.eventId,
    title: story.title,
    summary: story.summaryEn,
    summary_en: story.summaryEn,
    summary_hi: story.summaryHi,
    canonical_url: story.canonicalUrl || story.sources[0]?.url || 'https://example.com',
    image_url: story.imageUrl,
    published_at: story.publishedAt,
    source_name: story.sourceName || story.sources[0]?.name || 'Source',
    category: story.category,
    importance: story.tier === 'critical' ? 5 : story.tier === 'high' ? 4 : story.tier === 'medium' ? 3 : 1,
    source_count: story.sourceCount,
  };
}

/**
 * Visual briefing: header + up to 5 photo/link-preview story cards + remaining digest text.
 * Still one consolidated briefing flow — not one message per collected RSS item.
 */
export async function deliverVisualBriefing(
  bot: Bot,
  chatId: number,
  html: string,
  bodyJson: string | null | undefined,
  language: Language = 'both'
): Promise<{ parts: number; cards: number }> {
  let stories: ReportStory[] = [];
  let stats: { articles?: number; events?: number; sources?: number; coverageHours?: number } = {};
  if (bodyJson) {
    try {
      const parsed = JSON.parse(bodyJson) as { stories?: ReportStory[]; stats?: typeof stats; language?: Language };
      stories = parsed.stories ?? [];
      stats = parsed.stats ?? {};
      if (parsed.language) language = parsed.language;
    } catch {
      stories = [];
    }
  }

  const featured = stories
    .filter((s) => s.tier === 'critical' || s.tier === 'high' || s.score >= 0.45)
    .slice(0, MAX_VISUAL_CARDS);

  const header = [
    '<b>TECH NEWS INTELLIGENCE BRIEFING</b>',
    stats.coverageHours != null ? `Coverage: last ${stats.coverageHours}h` : '',
    stats.articles != null ? `Articles reviewed: ${stats.articles}` : '',
    stats.events != null ? `Unique developments: ${stats.events}` : '',
    stats.sources != null ? `Sources: ${stats.sources}` : '',
    '',
    featured.length
      ? `<i>Top ${featured.length} stories below as visual cards${featured.some((s) => s.imageUrl) ? ' (with images when available)' : ''}.</i>`
      : '<i>Full digest follows.</i>',
  ]
    .filter(Boolean)
    .join('\n');

  await bot.api.sendMessage(chatId, header, {
    parse_mode: 'HTML',
    link_preview_options: { is_disabled: true },
  });

  let cards = 0;
  for (const story of featured) {
    try {
      await sendArticleCard(bot, chatId, storyToCard(story), language, true);
      cards += 1;
      await new Promise((r) => setTimeout(r, 400));
    } catch (error) {
      console.warn('[telegram] visual card failed', story.eventId, error);
    }
  }

  // Remainder digest: drop duplicated top titles to reduce wall-of-text
  let remainder = html;
  if (featured.length) {
    remainder = [
      '<b>FULL DIGEST</b>',
      '<i>Details, secondary sections, watchlist and source notes:</i>',
      '',
      html.replace(/^[\s\S]*?(?=\n<b>2\. |\n<b>8\. |\n<b>9\. |\n<b>10\. |$)/, '').trim() || html,
    ].join('\n');
  }

  const textParts = await deliverHtmlReport(bot, chatId, remainder, { disablePreview: false });
  return { parts: 1 + cards + textParts.parts, cards };
}

export function plainToSafeHtml(text: string): string {
  return escapeHtml(text);
}
