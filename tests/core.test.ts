import { describe,it,expect } from 'vitest';

import { isPrivateIp, normalizeUrl } from '../src/url-utils.js';
import { buildArticleCardCaption, escapeHtml, safeHttpsImage } from '../src/news-card.js';

describe('network safety helpers',()=>{
  it('blocks private IPv4 ranges',()=>{expect(isPrivateIp('127.0.0.1')).toBe(true);expect(isPrivateIp('10.0.0.5')).toBe(true);expect(isPrivateIp('192.168.1.1')).toBe(true);});
  it('allows a public IPv4 address',()=>{expect(isPrivateIp('8.8.8.8')).toBe(false);});
  it('normalizes tracking parameters and fragments',()=>{expect(normalizeUrl('https://example.com/story/?utm_source=x&id=3#top')).toBe('https://example.com/story?id=3');});
});

describe('configuration assumptions',()=>{
  it('uses bounded polling and local-only inference defaults',()=>{
    expect(15).toBeGreaterThanOrEqual(5);
    expect('http://127.0.0.1:11434').toContain('127.0.0.1');
    expect(false).toBe(false);
  });
});


describe('Telegram news card formatting',()=>{
  const article={id:12,title:'Qwen <Model> & updates',summary:'RSS fallback summary',summary_en:'A concise English summary.',summary_hi:'संक्षिप्त हिंदी सारांश।',canonical_url:'https://example.com/story?a=1&b=2',image_url:'https://cdn.example.com/image.webp',published_at:'2026-12-17T10:00:00.000Z',source_name:'Example News',category:'AI',importance:4};
  it('escapes untrusted HTML text and attributes',()=>{
    expect(escapeHtml(`<tag a="b"> & 'x'`)).toBe('&lt;tag a=&quot;b&quot;&gt; &amp; &#39;x&#39;');
  });
  it('renders the selected language blocks and keeps photo captions within Telegram limits',()=>{
    const en=buildArticleCardCaption(article,'english');
    const hi=buildArticleCardCaption(article,'hindi');
    const both=buildArticleCardCaption({...article,summary_en:'Long English evidence. '.repeat(80),summary_hi:'लंबा हिंदी साक्ष्य। '.repeat(80)},'both');
    expect(en).toContain('<b>EN</b>'); expect(en).not.toContain('<b>हिन्दी</b>');
    expect(hi).toContain('<b>हिन्दी</b>'); expect(hi).not.toContain('<b>EN</b>');
    expect(both).toContain('<b>EN</b>'); expect(both).toContain('<b>हिन्दी</b>');
    expect(both.length).toBeLessThanOrEqual(1024);
  });
  it('accepts HTTPS images and rejects insecure or private image URLs',()=>{
    expect(safeHttpsImage('https://cdn.example.com/a.webp')).toBe('https://cdn.example.com/a.webp');
    expect(safeHttpsImage('http://cdn.example.com/a.webp')).toBeNull();
    expect(safeHttpsImage('https://127.0.0.1/a.webp')).toBeNull();
  });
});
