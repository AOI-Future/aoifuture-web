// News delivery origin (FSA news-renewal design §6.7, decision D4a).
//
// serve_from = "vercel": Vercel builds and serves /news/ (today's behaviour).
// serve_from = "vps":    /news/ is served by the VPS news origin through an external rewrite in
//                        vercel.json; the Vercel build must not ship News pages, because Vercel
//                        serves a static file before it applies rewrites.
//
// origin.json and the rewrite block in vercel.json are only ever changed together, by
// scripts/news-origin-switch.mjs. CI (news-auto) checks that a `news-failover` PR is exactly
// that switch and nothing else.
import { readFileSync } from 'node:fs';

export const ORIGIN_SCHEMA = 'aoi.news.origin.v1';
export const SERVE_FROM = Object.freeze(['vercel', 'vps']);
// The VPS build references its own hashed assets under this prefix, so a Vercel build and a VPS
// build with different asset hashes never break each other.
export const NEWS_ASSETS_PREFIX = '/news/_origin';

export function validateOrigin(origin) {
  const errors = [];
  if (!origin || typeof origin !== 'object' || Array.isArray(origin)) return ['origin.json must be an object'];
  const allowed = new Set(['schema', 'serve_from', 'origin_url']);
  for (const key of Object.keys(origin)) if (!allowed.has(key)) errors.push(`unknown key: ${key}`);
  if (origin.schema !== ORIGIN_SCHEMA) errors.push(`schema must be ${ORIGIN_SCHEMA}`);
  if (!SERVE_FROM.includes(origin.serve_from)) errors.push(`serve_from must be one of ${SERVE_FROM.join('|')}`);
  let url;
  try { url = new URL(origin.origin_url); } catch { errors.push('origin_url must be an absolute URL'); }
  if (url) {
    if (url.protocol !== 'https:') errors.push('origin_url must be https');
    if (url.pathname !== '/' || url.search || url.hash || url.username || url.password) {
      errors.push('origin_url must be a bare https origin');
    }
  }
  return errors;
}

export function readOrigin(path = new URL('../../content/news/origin.json', import.meta.url)) {
  const origin = JSON.parse(readFileSync(path, 'utf8'));
  const errors = validateOrigin(origin);
  if (errors.length) throw new Error(`invalid src/content/news/origin.json: ${errors.join('; ')}`);
  return origin;
}

// Rewrites that send /news/* to the VPS origin. Order matters: Vercel applies the first match.
export function newsRewrites(originUrl) {
  const base = new URL(originUrl).origin;
  return [
    { source: '/news', destination: `${base}/news/` },
    { source: '/news/:path*', destination: `${base}/news/:path*` },
  ];
}

// Headers for the rewritten paths: never let the Vercel CDN cache the origin's answers, so every
// read reaches the VPS log (design §6.7 "キャッシュと数え方").
export const NEWS_REWRITE_HEADER = Object.freeze({
  source: '/news/:path*',
  headers: [{ key: 'x-vercel-enable-rewrite-caching', value: '0' }],
});

const isNewsRewrite = (rule) => typeof rule?.source === 'string'
  && (rule.source === '/news' || rule.source.startsWith('/news/'));
const isNewsRewriteHeader = (rule) => rule?.source === NEWS_REWRITE_HEADER.source
  && JSON.stringify(rule.headers) === JSON.stringify(NEWS_REWRITE_HEADER.headers);

// Pure function: returns the {origin, vercel} pair for the requested target.
export function switchOrigin({ origin, vercel }, to) {
  if (!SERVE_FROM.includes(to)) throw new Error(`target must be one of ${SERVE_FROM.join('|')}`);
  const nextOrigin = { ...origin, serve_from: to };
  const errors = validateOrigin(nextOrigin);
  if (errors.length) throw new Error(errors.join('; '));
  const next = { ...vercel };
  const otherRewrites = (vercel.rewrites ?? []).filter((rule) => !isNewsRewrite(rule));
  const otherHeaders = (vercel.headers ?? []).filter((rule) => !isNewsRewriteHeader(rule));
  if (to === 'vps') {
    next.rewrites = [...newsRewrites(nextOrigin.origin_url), ...otherRewrites];
    next.headers = [...otherHeaders, NEWS_REWRITE_HEADER];
  } else {
    if (otherRewrites.length) next.rewrites = otherRewrites; else delete next.rewrites;
    next.headers = otherHeaders;
  }
  return { origin: nextOrigin, vercel: next };
}

// True when a deployed config pair is consistent (the rewrite block matches serve_from).
export function originConsistent({ origin, vercel }) {
  const expected = switchOrigin({ origin, vercel }, origin.serve_from);
  return JSON.stringify(expected.vercel) === JSON.stringify(vercel);
}
