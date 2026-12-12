import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  NEWS_ASSETS_PREFIX,
  originConsistent,
  switchOrigin,
  validateOrigin,
} from '../src/lib/news/origin.mjs';
import { pruneTargets, shouldPrune } from '../scripts/news-origin-prune.mjs';
import { checkFailover, decide, touchesNews } from '../scripts/news-auto-check.mjs';

const origin = JSON.parse(readFileSync(new URL('../src/content/news/origin.json', import.meta.url), 'utf8'));
const vercel = JSON.parse(readFileSync(new URL('../vercel.json', import.meta.url), 'utf8'));
const current = { origin, vercel };

describe('news origin config', () => {
  it('ships serve_from=vercel with a consistent vercel.json (F1a: no rewrite yet)', () => {
    expect(validateOrigin(origin)).toEqual([]);
    expect(origin.serve_from).toBe('vercel');
    expect(originConsistent(current)).toBe(true);
    expect(vercel.rewrites ?? []).toEqual([]);
  });

  it('rejects unknown keys, bad targets and non-origin URLs', () => {
    expect(validateOrigin({ ...origin, extra: 1 })).toContain('unknown key: extra');
    expect(validateOrigin({ ...origin, serve_from: 'cdn' }).length).toBe(1);
    expect(validateOrigin({ ...origin, origin_url: 'http://x.example' })).toContain('origin_url must be https');
    expect(validateOrigin({ ...origin, origin_url: 'https://x.example/news' })).toContain('origin_url must be a bare https origin');
  });

  it('switches to vps and back without touching unrelated config', () => {
    const vps = switchOrigin(current, 'vps');
    expect(vps.origin.serve_from).toBe('vps');
    expect(vps.vercel.rewrites[0]).toEqual({ source: '/news', destination: `${new URL(origin.origin_url).origin}/news/` });
    expect(vps.vercel.rewrites[1].source).toBe('/news/:path*');
    expect(vps.vercel.headers.at(-1).headers).toEqual([{ key: 'x-vercel-enable-rewrite-caching', value: '0' }]);
    expect(originConsistent(vps)).toBe(true);
    expect(switchOrigin(vps, 'vps')).toEqual(vps);
    const back = switchOrigin(vps, 'vercel');
    expect(back).toEqual(current);
  });

  it('detects a hand-edited rewrite that disagrees with origin.json', () => {
    const vps = switchOrigin(current, 'vps');
    expect(originConsistent({ origin, vercel: vps.vercel })).toBe(false);
  });

  it('uses a /news/ asset prefix so VPS assets travel through the /news rewrite', () => {
    expect(NEWS_ASSETS_PREFIX.startsWith('/news/')).toBe(true);
  });
});

describe('news origin prune', () => {
  const vps = { ...origin, serve_from: 'vps' };
  it('prunes only on Vercel builds when serving from the VPS', () => {
    expect(shouldPrune({ VERCEL: '1' }, vps)).toBe(true);
    expect(shouldPrune({ VERCEL: '1' }, origin)).toBe(false);
    expect(shouldPrune({}, vps)).toBe(false);
    expect(shouldPrune({ VERCEL: '1', NEWS_ORIGIN_BUILD: '1' }, vps)).toBe(false);
  });
  it('targets only News HTML trees', () => {
    for (const target of pruneTargets('/r')) expect(target.endsWith('/news')).toBe(true);
  });
});

describe('news-auto check', () => {
  const vps = switchOrigin(current, 'vps');
  const failoverFiles = ['src/content/news/origin.json', 'vercel.json'];

  it('skips PRs without News paths', () => {
    expect(touchesNews(['src/pages/about.astro'])).toBe(false);
    expect(decide({ files: ['src/pages/about.astro'], labels: [], base: current, head: current }).mode).toBe('skip');
    expect(decide({ files: ['src/content/news/editions/x.json'], labels: [], base: current, head: current }))
      .toEqual({ mode: 'news', errors: [] });
  });

  it('accepts an exact failover switch in both directions', () => {
    expect(checkFailover(failoverFiles, vps, switchOrigin(vps, 'vercel'))).toEqual([]);
    expect(checkFailover(failoverFiles, current, vps)).toEqual([]);
  });

  it('rejects failover PRs with extra files, extra edits or no switch', () => {
    expect(checkFailover([...failoverFiles, 'src/pages/index.astro'], vps, switchOrigin(vps, 'vercel'))[0])
      .toMatch(/may only change/);
    const tampered = switchOrigin(vps, 'vercel');
    tampered.vercel = { ...tampered.vercel, redirects: [{ source: '/', destination: 'https://evil.example' }] };
    expect(checkFailover(failoverFiles, vps, tampered)).toContain('vercel.json differs from the output of news-origin-switch on the base branch');
    expect(checkFailover(failoverFiles, vps, vps)).toContain('news-failover must change serve_from');
    const moved = { origin: { ...vps.origin, origin_url: 'https://evil.example', serve_from: 'vercel' }, vercel: switchOrigin(vps, 'vercel').vercel };
    expect(checkFailover(failoverFiles, vps, moved)).toContain('news-failover must not change origin_url');
  });

  it('fails closed on publication labels before F3', () => {
    expect(decide({ files: [], labels: ['news-auto'], base: current, head: current }).errors.length).toBe(1);
  });

  it('flags inconsistent origin config on ordinary News PRs', () => {
    const head = { origin, vercel: vps.vercel };
    expect(decide({ files: ['vercel.json'], labels: [], base: current, head }).errors.length).toBe(1);
  });
});
