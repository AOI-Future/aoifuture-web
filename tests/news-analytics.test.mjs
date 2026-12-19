import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { readAnalytics, umamiTag, validateAnalytics } from '../src/lib/news/analytics.mjs';

const analytics = readAnalytics();
const withId = { ...analytics, umami: { ...analytics.umami, website_id: '0b1e8c2a-1f4e-4d1a-9a55-3c1d2e4f5a6b' } };
const vps = { serve_from: 'vps' };
const vercel = { serve_from: 'vercel' };
const originBuild = { NEWS_ORIGIN_BUILD: '1' };

describe('news analytics config (Umami, design §7)', () => {
  it('ships a valid config that keeps collection first-party under /news/_u/', () => {
    expect(validateAnalytics(analytics)).toEqual([]);
    expect(analytics.umami.script_src).toBe('/news/_u/script.js');
    expect(analytics.umami.host_url).toBe('/news/_u');
  });

  it('rejects third-party collection and malformed ids', () => {
    expect(validateAnalytics({ ...analytics, umami: { ...analytics.umami, script_src: 'https://cloud.umami.is/script.js' } }).length).toBe(1);
    expect(validateAnalytics({ ...analytics, umami: { ...analytics.umami, host_url: 'https://x.example' } }).length).toBe(1);
    expect(validateAnalytics({ ...analytics, umami: { ...analytics.umami, website_id: 'abc' } }).length).toBe(1);
  });

  it('renders the tag only in the production VPS origin build while serving from the VPS', () => {
    const tag = umamiTag({ analytics: withId, origin: vps, env: originBuild, mode: 'production' });
    expect(tag).toEqual({
      src: '/news/_u/script.js',
      'data-website-id': withId.umami.website_id,
      'data-host-url': '/news/_u',
      'data-domains': withId.umami.domains.join(','),
      'data-do-not-track': 'true',
    });
    expect(umamiTag({ analytics: withId, origin: vercel, env: originBuild, mode: 'production' })).toBeNull();
    expect(umamiTag({ analytics: withId, origin: vps, env: { VERCEL: '1' }, mode: 'production' })).toBeNull();
    expect(umamiTag({ analytics: withId, origin: vps, env: originBuild, mode: 'review' })).toBeNull();
    const noId = { ...analytics, umami: { ...analytics.umami, website_id: '' } };
    expect(umamiTag({ analytics: noId, origin: vps, env: originBuild, mode: 'production' })).toBeNull();
  });
});

describe('news share and source events', () => {
  const share = readFileSync(new URL('../src/components/news/NewsShareBox.astro', import.meta.url), 'utf8');
  const card = readFileSync(new URL('../src/components/news/NewsSignalCard.astro', import.meta.url), 'utf8');

  it('tags share buttons with share_click and UTM including the edition id', () => {
    expect(share.match(/data-umami-event="share_click"/g)?.length).toBe(2);
    expect(share).toContain("utm_medium: 'share'");
    expect(share).toContain('utm_content: edition.edition_id');
  });

  it('tags direct source links with outbound_source_click', () => {
    expect(card).toContain('data-umami-event="outbound_source_click"');
  });
});
