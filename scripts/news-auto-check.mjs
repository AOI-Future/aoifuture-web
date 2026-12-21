#!/usr/bin/env node
// news-auto: the one required check for News (FSA news-renewal design §6.3, §6.6, §10 F1a/F3).
//
//   HEAD_REF=<branch> node scripts/news-auto-check.mjs <base-sha> <head-sha> [labels-json]
//
// Writes `mode=<skip|failover|news|publish|retract>` to $GITHUB_OUTPUT (or stdout) and exits
// non-zero on a violation. Modes:
//   skip     - the PR touches no News path: the workflow ends here (seconds, no npm ci).
//   failover - the PR carries the `news-failover` label: it may change only origin.json and the
//              News routes of vercel.json, exactly as scripts/news-origin-switch.mjs does.
//   publish  - `news-auto` (F3, automated daily Edition): branch news/auto/<edition_id>; adds
//              exactly editions/<id>.json and events/<id>.json, nothing else. Public v2 Edition,
//              schema + validateEditionSnapshot, no D6 fields (AOI view / hypothesis / movement
//              stay in the private AOI Nexus), one revision-1 edition-published event, no private
//              markers. The workflow then runs npm ci, test:news and check:news-public.
//   retract  - `news-retract` (§6.5 withdrawal): branch news/fix/retract-<edition_id>; modifies
//              exactly that public Edition and changes only publication_status (to withdrawn),
//              withdrawn_at and withdrawal_note (RETRACT_KEYS). Same npm steps as publish.
//   news     - any other PR touching News paths: the workflow runs npm ci + test:news.
// `news-correct` (§6.5 notes on published items) is reserved for F4 and fails closed.
import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { originConsistent, switchOrigin, validateOrigin } from '../src/lib/news/origin.mjs';
import { validateEditionSnapshot } from './news-contract/validator.mjs';
import { validateRevisionEvents } from './news-contract/rolling-feed.mjs';
import { scanPublicNewsText } from './news-bridge/public-content-privacy.mjs';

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
export const PUBLICATION_LABELS = Object.freeze({ 'news-auto': 'publish', 'news-retract': 'retract' });
export const RESERVED_LABELS = Object.freeze(['news-correct']);
// The only Edition keys a withdrawal may change (design §6.1 「訂正と取り下げのゲート」, 差分の制限).
export const RETRACT_KEYS = Object.freeze(['publication_status', 'withdrawn_at', 'withdrawal_note']);
// D6 (2026-12-12): never in a new public Edition.
export const D6_ITEM_KEYS = Object.freeze(['aoi_note']);
export const D6_AXIS_KEYS = Object.freeze(['hypothesis', 'movement', 'movement_reason']);
const EDITION_ID = '[0-9]{4}-[0-9]{2}-[0-9]{2}-(?:[01][0-9]|2[0-3])[0-5][0-9]';
export const PUBLISH_BRANCH = new RegExp(`^news/auto/(${EDITION_ID})$`);
export const RETRACT_BRANCH = new RegExp(`^news/fix/retract-(${EDITION_ID})$`);
const editionPath = (id) => `src/content/news/editions/${id}.json`;
const eventsPath = (id) => `src/content/news/events/${id}.json`;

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

const contractErrors = (validation) => validation.errors.map((entry) => `${entry.code} ${entry.path}: ${entry.message}`);
const privacyErrors = (name, text) => scanPublicNewsText(text).map((marker) => `${name}: private marker (${marker})`);
const canonical = (value) => {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object') return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${canonical(value[key])}`).join(',')}}`;
  return JSON.stringify(value);
};
const parse = (name, text, errors) => {
  try { return JSON.parse(text); } catch (error) { errors.push(`${name}: invalid JSON (${error.message})`); return undefined; }
};

// changes: [{ status: 'A'|'M'|'D'|..., path }]; read(path) -> text at the head (or undefined).
export function checkPublish({ changes, branch, read }) {
  const errors = [];
  const id = PUBLISH_BRANCH.exec(branch ?? '')?.[1];
  if (!id) return [`news-auto branch must be news/auto/<edition_id> (YYYY-MM-DD-HHMM), got ${branch || '(none)'}`];
  const expected = [editionPath(id), eventsPath(id)];
  const unexpected = changes.filter((change) => !expected.includes(change.path));
  if (unexpected.length) errors.push(`news-auto may only add ${expected.join(', ')}; also changed: ${unexpected.map((change) => change.path).join(', ')}`);
  for (const path of expected) {
    const change = changes.find((entry) => entry.path === path);
    if (!change) errors.push(`news-auto must add ${path}`);
    else if (change.status !== 'A') errors.push(`news-auto must add ${path} as a new file (status ${change.status})`);
  }
  if (errors.length) return errors;

  const editionText = read(expected[0]);
  const eventsText = read(expected[1]);
  const edition = parse(expected[0], editionText, errors);
  const events = parse(expected[1], eventsText, errors);
  if (!edition || !events) return errors;
  errors.push(...privacyErrors(expected[0], editionText), ...privacyErrors(expected[1], eventsText));
  if (edition.schema_version !== 'aoi.news.edition.v2') errors.push('news-auto Edition must be aoi.news.edition.v2');
  if (edition.edition_id !== id) errors.push(`edition_id ${edition.edition_id} must equal the branch id ${id}`);
  if (edition.publication_status !== 'public') errors.push('news-auto Edition must be publication_status public');
  for (const [index, item] of (Array.isArray(edition.items) ? edition.items : []).entries()) {
    for (const key of D6_ITEM_KEYS) if (Object.hasOwn(item ?? {}, key)) errors.push(`items[${index}].${key} is Nexus-only (D6)`);
    if (item?.change && item.change.kind !== 'new') errors.push(`items[${index}].change.kind must be new in a new Edition`);
  }
  for (const [index, axis] of (Array.isArray(edition.axes) ? edition.axes : []).entries()) {
    for (const key of D6_AXIS_KEYS) if (Object.hasOwn(axis ?? {}, key)) errors.push(`axes[${index}].${key} is Nexus-only (D6)`);
  }
  errors.push(...contractErrors(validateEditionSnapshot(edition)));
  if (!Array.isArray(events) || events.length !== 1) errors.push(`${expected[1]} must hold exactly one event`);
  else {
    const [event] = events;
    if (event?.revision !== 1 || event?.event_kind !== 'edition-published') errors.push('the event must be revision 1 edition-published');
    errors.push(...contractErrors(validateRevisionEvents(events, [edition])));
  }
  return errors;
}

// readBase/readHead(path) -> text on each side.
export function checkRetract({ changes, branch, readBase, readHead }) {
  const errors = [];
  const id = RETRACT_BRANCH.exec(branch ?? '')?.[1];
  if (!id) return [`news-retract branch must be news/fix/retract-<edition_id>, got ${branch || '(none)'}`];
  const path = editionPath(id);
  if (changes.length !== 1 || changes[0].path !== path || changes[0].status !== 'M') {
    return [`news-retract may only modify ${path}; changed: ${changes.map((change) => `${change.status} ${change.path}`).join(', ') || '(nothing)'}`];
  }
  const headText = readHead(path);
  const base = parse(`base ${path}`, readBase(path), errors);
  const head = parse(path, headText, errors);
  if (!base || !head) return errors;
  if (base.publication_status !== 'public') errors.push(`only a public Edition can be withdrawn (base is ${base.publication_status})`);
  if (head.publication_status !== 'withdrawn') errors.push('news-retract must set publication_status withdrawn');
  const strip = (edition) => Object.fromEntries(Object.entries(edition).filter(([key]) => !RETRACT_KEYS.includes(key)));
  if (canonical(strip(base)) !== canonical(strip(head))) errors.push(`news-retract may change only ${RETRACT_KEYS.join(', ')}`);
  errors.push(...privacyErrors(path, headText));
  errors.push(...contractErrors(validateEditionSnapshot(head)));
  return errors;
}

export function decide({ files, labels, base, head, changes = [], branch, read, readBase }) {
  const reserved = labels.filter((label) => RESERVED_LABELS.includes(label));
  if (reserved.length) return { mode: 'news', errors: [`labels ${reserved.join(', ')} are not enabled yet (F4)`] };
  const publication = labels.filter((label) => Object.hasOwn(PUBLICATION_LABELS, label));
  if (publication.length > 1 || (publication.length && labels.includes('news-failover'))) {
    return { mode: 'news', errors: [`conflicting News labels: ${[...publication, ...labels.filter((label) => label === 'news-failover')].join(', ')}`] };
  }
  if (publication.length) {
    const mode = PUBLICATION_LABELS[publication[0]];
    const errors = mode === 'publish'
      ? checkPublish({ changes, branch, read })
      : checkRetract({ changes, branch, readBase, readHead: read });
    return { mode, errors };
  }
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
const show = (sha, path) => { try { return git('show', `${sha}:${path}`); } catch { return undefined; } };
const readSide = (sha) => ({
  origin: JSON.parse(git('show', `${sha}:src/content/news/origin.json`)),
  vercel: JSON.parse(git('show', `${sha}:vercel.json`)),
});
const readSideOrNull = (sha) => { try { return readSide(sha); } catch { return null; } };

if (import.meta.url === `file://${process.argv[1]}`) {
  const [baseSha, headSha, labelsJson = '[]'] = process.argv.slice(2);
  if (!baseSha || !headSha) {
    console.error('usage: HEAD_REF=<branch> news-auto-check.mjs <base-sha> <head-sha> [labels-json]');
    process.exit(2);
  }
  const files = git('diff', '--name-only', `${baseSha}...${headSha}`).split('\n').filter(Boolean);
  const changes = git('diff', '--name-status', '--no-renames', `${baseSha}...${headSha}`).split('\n').filter(Boolean)
    .map((line) => { const [status, path] = line.split('\t'); return { status: status[0], path }; });
  const labels = JSON.parse(labelsJson);
  let base = readSideOrNull(baseSha);
  const head = readSideOrNull(headSha);
  // The first PR that introduces origin.json has no origin.json on its base: treat it as vercel.
  if (!base && head) base = { origin: { ...head.origin, serve_from: 'vercel' }, vercel: JSON.parse(git('show', `${baseSha}:vercel.json`)) };
  // The merge base, so a retraction compares against the Edition as it was when the branch was cut.
  const mergeBase = git('merge-base', baseSha, headSha).trim();
  const { mode, errors } = decide({
    files, labels, base, head, changes, branch: process.env.HEAD_REF,
    read: (path) => show(headSha, path), readBase: (path) => show(mergeBase, path),
  });
  const out = process.env.GITHUB_OUTPUT;
  if (out) appendFileSync(out, `mode=${mode}\n`);
  console.log(`news-auto: mode=${mode} files=${files.length} labels=${labels.join(',') || '-'}`);
  for (const message of errors) console.error(`news-auto: ${message}`);
  process.exit(errors.length ? 1 : 0);
}
