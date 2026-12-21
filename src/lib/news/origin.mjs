// News delivery origin (FSA news-renewal design §6.7, decision D4a).
//
// serve_from = "vercel": Vercel builds and serves /news/ (today's behaviour).
// serve_from = "vps":    /news/ is served by the VPS news origin through an external rewrite in
//                        vercel.json routes; the Vercel build still drops its News pages
//                        (news-origin-prune) so nothing can shadow the VPS.
//
// origin.json and the News routes in vercel.json are only ever changed together, by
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

// vercel.json uses the `routes` form (FSA news-renewal design §14.2, Q15): only routes can carry
// `transforms`, and Vercel does not allow `routes` next to `headers`/`rewrites`/`redirects`.
//
// Origin authentication (Q15): every request Vercel proxies to the VPS gets ORIGIN_AUTH_HEADER set
// (op "set" replaces anything the visitor sent) to the value of the Vercel environment variable
// ORIGIN_AUTH_ENV. The origin compares it with its own copy (a 600 file on the VPS) and trusts the
// x-vercel-* headers (reader IP, request id) only when it matches. The value is never in git.
export const ORIGIN_AUTH_HEADER = 'x-aoi-origin-auth';
export const ORIGIN_AUTH_ENV = 'NEWS_ORIGIN_AUTH';

const originAuthTransform = () => ({
  type: 'request.headers',
  op: 'set',
  target: { key: ORIGIN_AUTH_HEADER },
  args: `$${ORIGIN_AUTH_ENV}`,
  env: [ORIGIN_AUTH_ENV],
});

// Routes that send /news/* to the VPS origin. They come first in `routes`, so Vercel proxies
// /news/* before it looks at its own files (the prune step still removes shipped News pages).
// x-vercel-enable-rewrite-caching: 0 keeps the Vercel CDN from caching the origin's answers, so
// every read reaches the VPS log (design §6.7 "キャッシュと数え方").
//
// Preview deployments (any *.vercel.app host) skip these routes and serve the News pages of their
// own build, so News changes stay reviewable in review mode before publication; news-origin-prune
// keeps those pages outside production. Only the custom domains (www.aoifuture.com) are proxied.
// `missing` (not `has`) so that an unexpected production host still goes to the VPS.
export const PREVIEW_HOST_PATTERN = '.*\\.vercel\\.app';
export function newsRoutes(originUrl) {
  const base = new URL(originUrl).origin;
  const headers = { 'x-vercel-enable-rewrite-caching': '0' };
  const missing = [{ type: 'host', value: PREVIEW_HOST_PATTERN }];
  return [
    { src: '/news', dest: `${base}/news/`, headers, missing, transforms: [originAuthTransform()] },
    { src: '/news/(.*)', dest: `${base}/news/$1`, headers, missing, transforms: [originAuthTransform()] },
  ];
}

const isNewsRoute = (rule) => typeof rule?.src === 'string' && typeof rule?.dest === 'string'
  && (rule.src === '/news' || rule.src.startsWith('/news/'));

// Pure function: returns the {origin, vercel} pair for the requested target.
export function switchOrigin({ origin, vercel }, to) {
  if (!SERVE_FROM.includes(to)) throw new Error(`target must be one of ${SERVE_FROM.join('|')}`);
  const nextOrigin = { ...origin, serve_from: to };
  const errors = validateOrigin(nextOrigin);
  if (errors.length) throw new Error(errors.join('; '));
  for (const key of ['headers', 'rewrites', 'redirects', 'cleanUrls', 'trailingSlash']) {
    if (key in vercel) throw new Error(`vercel.json must use routes only (found "${key}")`);
  }
  const otherRoutes = (vercel.routes ?? []).filter((rule) => !isNewsRoute(rule));
  const routes = to === 'vps' ? [...newsRoutes(nextOrigin.origin_url), ...otherRoutes] : otherRoutes;
  return { origin: nextOrigin, vercel: { ...vercel, routes } };
}

// True when a deployed config pair is consistent (the rewrite block matches serve_from).
export function originConsistent({ origin, vercel }) {
  const expected = switchOrigin({ origin, vercel }, origin.serve_from);
  return JSON.stringify(expected.vercel) === JSON.stringify(vercel);
}
