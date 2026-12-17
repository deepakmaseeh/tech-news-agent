import type { Bot } from 'grammy';
import { escapeHtml } from './news-card.js';

const TELEGRAM_LIMIT = 3900;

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
    let chunk = remaining.slice(0, cut).trimEnd();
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
  const urlSafe = avoidSplittingUrl(window);
  return urlSafe;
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

export function plainToSafeHtml(text: string): string {
  return escapeHtml(text).replace(/\n/g, '\n');
}
