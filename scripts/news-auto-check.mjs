#!/usr/bin/env node
// news-auto: the one required check for News (FSA news-renewal design §6.3, §6.6, §10 F1a).
//
//   node scripts/news-auto-check.mjs <base-sha> <head-sha> [labels-json]
//
// Writes `mode=<skip|failover|news>` to $GITHUB_OUTPUT (or stdout) and exits non-zero on a
// violation. Modes:
//   skip     - the PR touches no News path: the workflow ends here (seconds, no npm ci).
//   failover - the PR carries the `news-failover` label: it may change only origin.json and the
//              News routes of vercel.json, exactly as scripts/news-origin-switch.mjs does.
//   news     - any other PR touching News paths: the workflow runs npm ci + test:news.
// Automated publication labels (news-auto, news-retract, news-correct) are reserved for F3 and
// fail closed until that phase extends this check.
import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { originConsistent, switchOrigin, validateOrigin } from '../src/lib/news/origin.mjs';

export const NEWS_PATH_PREFIXES = Object.freeze([
  'src/content/news/',
  'src/pages/news/',
  'src/components/news/',
  'src/lib/news/',
  'src/styles/news',
  'scripts/news',
  'scripts/verify-news-build.mjs',
  'scripts/generate-news-og.mjs',
  'schemas/news',
  'tests/news',
  'vercel.json',
  'astro.config.mjs',
  'package.json',
  'package-lock.json',
  '.github/workflows/news-auto.yml',
]);
export const FAILOVER_FILES = Object.freeze(['src/content/news/origin.json', 'vercel.json']);
export const RESERVED_LABELS = Object.freeze(['news-auto', 'news-retract', 'news-correct']);

export const touchesNews = (files) => files.some((file) => NEWS_PATH_PREFIXES.some((prefix) => file.startsWith(prefix)));

// base/head: { origin, vercel } parsed from each side of the PR.
export function checkFailover(files, base, head) {
  const errors = [];
  const extra = files.filter((file) => !FAILOVER_FILES.includes(file));
  if (extra.length) errors.push(`news-failover may only change ${FAILOVER_FILES.join(', ')}; also changed: ${extra.join(', ')}`);
  const originErrors = validateOrigin(head.origin);
  if (originErrors.length) errors.push(...originErrors.map((message) => `origin.json: ${message}`));
  if (!originErrors.length) {
    if (head.origin.origin_url !== base.origin.origin_url) errors.push('news-failover must not change origin_url');
    if (head.origin.serve_from === base.origin.serve_from) errors.push('news-failover must change serve_from');
    let expected;
    try { expected = switchOrigin(base, head.origin.serve_from); } catch (error) { errors.push(`base vercel.json: ${error.message}`); }
    if (expected && JSON.stringify(expected.vercel) !== JSON.stringify(head.vercel)) {
      errors.push('vercel.json differs from the output of news-origin-switch on the base branch');
    }
  }
  return errors;
}

export function decide({ files, labels, base, head }) {
  const reserved = labels.filter((label) => RESERVED_LABELS.includes(label));
  if (reserved.length) return { mode: 'news', errors: [`labels ${reserved.join(', ')} are not enabled before F3`] };
  if (labels.includes('news-failover')) return { mode: 'failover', errors: checkFailover(files, base, head) };
  if (!touchesNews(files)) return { mode: 'skip', errors: [] };
  const errors = [];
  if (head) {
    try {
      if (!originConsistent(head)) errors.push('origin.json and vercel.json News routes disagree (use news-origin-switch)');
    } catch (error) { errors.push(`vercel.json: ${error.message}`); }
  }
  return { mode: 'news', errors };
}

const git = (...args) => execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
const readSide = (sha) => ({
  origin: JSON.parse(git('show', `${sha}:src/content/news/origin.json`)),
  vercel: JSON.parse(git('show', `${sha}:vercel.json`)),
});
const readSideOrNull = (sha) => { try { return readSide(sha); } catch { return null; } };

if (import.meta.url === `file://${process.argv[1]}`) {
  const [baseSha, headSha, labelsJson = '[]'] = process.argv.slice(2);
  if (!baseSha || !headSha) {
    console.error('usage: news-auto-check.mjs <base-sha> <head-sha> [labels-json]');
    process.exit(2);
  }
  const files = git('diff', '--name-only', `${baseSha}...${headSha}`).split('\n').filter(Boolean);
  const labels = JSON.parse(labelsJson);
  let base = readSideOrNull(baseSha);
  const head = readSideOrNull(headSha);
  // The first PR that introduces origin.json has no origin.json on its base: treat it as vercel.
  if (!base && head) base = { origin: { ...head.origin, serve_from: 'vercel' }, vercel: JSON.parse(git('show', `${baseSha}:vercel.json`)) };
  const { mode, errors } = decide({ files, labels, base, head });
  const out = process.env.GITHUB_OUTPUT;
  if (out) appendFileSync(out, `mode=${mode}\n`);
  console.log(`news-auto: mode=${mode} files=${files.length} labels=${labels.join(',') || '-'}`);
  for (const message of errors) console.error(`news-auto: ${message}`);
  process.exit(errors.length ? 1 : 0);
}
