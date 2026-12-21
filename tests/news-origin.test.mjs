import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  NEWS_ASSETS_PREFIX,
  ORIGIN_AUTH_ENV,
  ORIGIN_AUTH_HEADER,
  PREVIEW_HOST_PATTERN,
  originConsistent,
  switchOrigin,
  validateOrigin,
} from '../src/lib/news/origin.mjs';
import { pruneTargets, shouldPrune } from '../scripts/news-origin-prune.mjs';
import { checkFailover, decide, touchesNews } from '../scripts/news-auto-check.mjs';

const shippedOrigin = JSON.parse(readFileSync(new URL('../src/content/news/origin.json', import.meta.url), 'utf8'));
const shippedVercel = JSON.parse(readFileSync(new URL('../vercel.json', import.meta.url), 'utf8'));
const shipped = { origin: shippedOrigin, vercel: shippedVercel };
// The tests below start from the "served by Vercel" form of the shipped config, so they pass in
// both states the repository can be in: serve_from=vps (F1b) and serve_from=vercel (after a
// news-failover PR, which runs no tests but must not leave main red).
const current = switchOrigin(shipped, 'vercel');
const { origin, vercel } = current;

describe('news origin config', () => {
  it('ships a consistent origin.json / vercel.json pair', () => {
    expect(validateOrigin(shippedOrigin)).toEqual([]);
    expect(originConsistent(shipped)).toBe(true);
    const proxied = shippedVercel.routes.filter((rule) => rule.dest);
    if (shippedOrigin.serve_from === 'vps') {
      // F1b: the two News routes come first, so Vercel proxies /news/* before its own files.
      expect(shippedVercel.routes.slice(0, 2)).toEqual(proxied);
      expect(proxied.map((rule) => rule.src)).toEqual(['/news', '/news/(.*)']);
    } else {
      expect(proxied).toEqual([]);
    }
    expect(vercel.routes.filter((rule) => rule.dest)).toEqual([]);
  });

  it('uses the routes form only (Vercel rejects routes next to headers/rewrites/redirects)', () => {
    for (const key of ['headers', 'rewrites', 'redirects', 'cleanUrls', 'trailingSlash']) expect(key in shippedVercel).toBe(false);
    expect(() => switchOrigin({ origin, vercel: { ...vercel, headers: [] } }, 'vps')).toThrow(/routes only/);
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
    const base = new URL(origin.origin_url).origin;
    expect(vps.vercel.routes[0].src).toBe('/news');
    expect(vps.vercel.routes[0].dest).toBe(`${base}/news/`);
    expect(vps.vercel.routes[1]).toMatchObject({ src: '/news/(.*)', dest: `${base}/news/$1` });
    for (const rule of vps.vercel.routes.slice(0, 2)) {
      expect(rule.headers).toEqual({ 'x-vercel-enable-rewrite-caching': '0' });
      // previews (*.vercel.app) keep their own review build; custom domains go to the VPS
      expect(rule.missing).toEqual([{ type: 'host', value: PREVIEW_HOST_PATTERN }]);
      expect(rule.continue).toBeUndefined();
    }
    expect(vps.vercel.routes.slice(2)).toEqual(vercel.routes);
    expect(originConsistent(vps)).toBe(true);
    expect(switchOrigin(vps, 'vps')).toEqual(vps);
    const back = switchOrigin(vps, 'vercel');
    expect(back).toEqual(current);
  });

  it('sets the origin auth header from the Vercel environment on every News route (Q15)', () => {
    const vps = switchOrigin(current, 'vps');
    for (const rule of vps.vercel.routes.filter((r) => r.dest)) {
      expect(rule.transforms).toEqual([{
        type: 'request.headers',
        op: 'set',
        target: { key: ORIGIN_AUTH_HEADER },
        args: `$${ORIGIN_AUTH_ENV}`,
        env: [ORIGIN_AUTH_ENV],
      }]);
    }
    // the secret itself never appears in the repository config
    expect(JSON.stringify(vps.vercel)).not.toMatch(/[0-9a-f]{32}/);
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
  const prod = { VERCEL: '1', VERCEL_ENV: 'production', VERCEL_PROJECT_PRODUCTION_URL: 'www.aoifuture.com' };
  it('prunes only the aoifuture.com production deployment when serving from the VPS', () => {
    expect(shouldPrune(prod, vps)).toBe(true);
    expect(shouldPrune({ ...prod, VERCEL_PROJECT_PRODUCTION_URL: 'aoifuture.com' }, vps)).toBe(true);
    expect(shouldPrune(prod, origin)).toBe(false);
    expect(shouldPrune({}, vps)).toBe(false);
    expect(shouldPrune({ ...prod, NEWS_ORIGIN_BUILD: '1' }, vps)).toBe(false);
    expect(shouldPrune({ ...prod, VERCEL_ENV: 'preview' }, vps)).toBe(false); // previews keep review pages
    expect(shouldPrune({ ...prod, VERCEL_PROJECT_PRODUCTION_URL: 'aoifuture-web-abc.vercel.app' }, vps)).toBe(false);
    expect(shouldPrune({ ...prod, VERCEL_PROJECT_PRODUCTION_URL: 'evilaoifuture.com' }, vps)).toBe(false);
  });

  it('skips the VPS routes on preview hosts only', () => {
    const re = new RegExp(`^${PREVIEW_HOST_PATTERN}$`);
    expect(re.test('aoifuture-web-6gev-git-feat-x-aoifuture-projects.vercel.app')).toBe(true);
    expect(re.test('www.aoifuture.com')).toBe(false);
    expect(re.test('aoifuture.com')).toBe(false);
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
    const noAuth = switchOrigin(current, 'vps');
    noAuth.vercel = { ...noAuth.vercel, routes: noAuth.vercel.routes.map(({ transforms, ...rule }) => rule) };
    expect(checkFailover(failoverFiles, current, noAuth)).toContain('vercel.json differs from the output of news-origin-switch on the base branch');
  });

  it('keeps news-correct reserved and rejects conflicting labels (F3)', () => {
    expect(decide({ files: [], labels: ['news-correct'], base: current, head: current }).errors.length).toBe(1);
    expect(decide({ files: [], labels: ['news-auto', 'news-retract'], base: current, head: current }).errors[0]).toMatch(/conflicting/);
    expect(decide({ files: [], labels: ['news-auto', 'news-failover'], base: current, head: current }).errors[0]).toMatch(/conflicting/);
  });

  it('flags inconsistent origin config on ordinary News PRs', () => {
    const head = { origin, vercel: vps.vercel };
    expect(decide({ files: ['vercel.json'], labels: [], base: current, head }).errors.length).toBe(1);
  });
});
