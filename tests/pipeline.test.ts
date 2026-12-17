import { describe, it, expect } from 'vitest';
import { scoreEvent, reportSectionForCategory, isCriticalSecurityStory } from '../src/ranking.js';
import { splitTelegramHtml } from '../src/telegram-delivery.js';
import { readFileSync } from 'node:fs';
// Note: do not import src/report.ts here — it opens SQLite and requires Telegram env.

describe('importance ranking', () => {
  it('ranks multi-source security higher than single low-signal item', () => {
    const critical = scoreEvent({
      baseImportance: 4,
      sourceCount: 3,
      distinctSourceClasses: 2,
      category: 'security',
      title: 'Critical CVE in widely used package actively exploited',
      summary: 'CISA adds vulnerability to known exploited catalog',
      hasOfficialSource: true,
      hasIndependentPress: true,
      hasAcademicSource: false,
    });
    const low = scoreEvent({
      baseImportance: 1,
      sourceCount: 1,
      distinctSourceClasses: 1,
      category: 'ai',
      title: 'Company blog: minor tip of the week',
      summary: 'A short tip',
      hasOfficialSource: true,
      hasIndependentPress: false,
      hasAcademicSource: false,
    });
    expect(critical.score).toBeGreaterThan(low.score);
    expect(['critical', 'high']).toContain(critical.tier);
    expect(low.tier).toBe('low');
  });

  it('maps categories to report sections', () => {
    expect(reportSectionForCategory('security', 'CVE-2026-1', '')).toBe('cybersecurity');
    expect(reportSectionForCategory('ai', 'New open-weight LLM release', '')).toBe('ai');
    expect(reportSectionForCategory('india-tech', 'Indian DPI update', '')).toBe('india');
  });

  it('detects critical security stories for optional escalation', () => {
    expect(isCriticalSecurityStory('Actively exploited zero-day CVE-2026-1', 'patch now', 'security', 4)).toBe(true);
    expect(isCriticalSecurityStory('New laptop launch', 'thin and light', 'hardware', 4)).toBe(false);
  });
});

describe('telegram HTML splitting', () => {
  it('does not split short messages', () => {
    expect(splitTelegramHtml('<b>Hello</b>')).toEqual(['<b>Hello</b>']);
  });

  it('splits long reports at boundaries and numbers parts', () => {
    const body = Array.from({ length: 40 }, (_, i) => `<b>Section ${i}</b>\n\nStory text ${i}\nhttps://example.com/story/${i}`).join('\n\n');
    const parts = splitTelegramHtml(body, 800);
    expect(parts.length).toBeGreaterThan(1);
    expect(parts[0]).toContain('Part 1/');
    for (const part of parts) {
      expect(part.length).toBeLessThanOrEqual(900);
      const opens = (part.match(/</g) || []).length;
      const closes = (part.match(/>/g) || []).length;
      expect(opens).toBe(closes);
    }
  });
});

describe('no ordinary per-article telegram delivery invariant', () => {
  it('worker fetch_source path no longer queues ordinary breaking alerts by default', () => {
    const worker = readFileSync('src/worker.ts', 'utf8');
    const config = readFileSync('src/config.ts', 'utf8');
    expect(config).toContain('CRITICAL_SECURITY_ALERTS_ENABLED');
    expect(worker).toContain('Ordinary breaking alerts removed');
    expect(worker).toContain("job.type === 'deliver_report'");
    expect(worker).toContain("job.type === 'generate_report'");
  });

  it('telegram /latest uses consolidated report, not article cards', () => {
    const telegram = readFileSync('src/telegram.ts', 'utf8');
    expect(telegram).toContain('getLatestDeliveredReport');
    expect(telegram).toContain("bot.command('report'");
    expect(telegram).toContain("bot.command('collect'");
    expect(telegram).not.toMatch(/bot\.command\('latest'[\s\S]*sendArticleCard/);
  });
});
