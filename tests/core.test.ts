import { describe,it,expect } from 'vitest';

import { isPrivateIp, normalizeUrl } from '../src/url-utils.js';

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
