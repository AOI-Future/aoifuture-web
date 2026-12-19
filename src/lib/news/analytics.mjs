// News reader analytics (FSA news-renewal design §7.1, §7.3, §10 F1b).
//
// Umami (self-hosted on the VPS, no cookies) is collected through the same /news/* rewrite as the
// pages: the tracker is /news/_u/script.js and it posts to /news/_u/api/send, both proxied by the
// VPS news origin to its Umami container. That path only exists while /news/ is served from the
// VPS, so the tag is rendered only in the VPS origin build (NEWS_ORIGIN_BUILD=1) of a production
// build with origin.json serve_from=vps and a website id set. A failover to Vercel
// (serve_from=vercel) therefore drops the tag without touching this file.
import { readFileSync } from 'node:fs';

export const ANALYTICS_SCHEMA = 'aoi.news.analytics.v1';
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export function validateAnalytics(config) {
  const errors = [];
  if (!config || typeof config !== 'object') return ['analytics.json must be an object'];
  if (config.schema !== ANALYTICS_SCHEMA) errors.push(`schema must be ${ANALYTICS_SCHEMA}`);
  const u = config.umami;
  if (!u || typeof u !== 'object') return [...errors, 'umami must be an object'];
  if (u.website_id !== '' && !UUID_RE.test(u.website_id ?? '')) errors.push('umami.website_id must be "" or a lowercase UUID');
  // Collection must stay first-party under /news/_u/ (the only path the origin proxies to Umami).
  if (u.script_src !== '/news/_u/script.js') errors.push('umami.script_src must be /news/_u/script.js');
  if (u.host_url !== '/news/_u') errors.push('umami.host_url must be /news/_u');
  if (!Array.isArray(u.domains) || !u.domains.length || u.domains.some((d) => typeof d !== 'string' || !d)) {
    errors.push('umami.domains must be a non-empty list of host names');
  }
  return errors;
}

export function readAnalytics(path = new URL('../../content/news/analytics.json', import.meta.url)) {
  const config = JSON.parse(readFileSync(path, 'utf8'));
  const errors = validateAnalytics(config);
  if (errors.length) throw new Error(`invalid src/content/news/analytics.json: ${errors.join('; ')}`);
  return config;
}

// Returns the <script> attributes for the Umami tracker, or null when it must not be rendered.
export function umamiTag({ analytics, origin, env, mode }) {
  const u = analytics.umami;
  if (!u.website_id) return null;
  if (origin.serve_from !== 'vps') return null;
  if (env.NEWS_ORIGIN_BUILD !== '1') return null;
  if (mode !== 'production') return null;
  return {
    src: u.script_src,
    'data-website-id': u.website_id,
    'data-host-url': u.host_url,
    'data-domains': u.domains.join(','),
    'data-do-not-track': 'true',
  };
}
