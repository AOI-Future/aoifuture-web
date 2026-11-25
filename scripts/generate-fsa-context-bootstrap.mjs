#!/usr/bin/env node
/**
 * P4: seed review-only FSA Context streams + bootstrap Edition (closure-safe).
 * Usage: node scripts/generate-fsa-context-bootstrap.mjs [--write]
 */
import { mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { validatePublicCatalog } from './news-contract/validator.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = resolve(__dirname, '..');
const write = process.argv.includes('--write');

const POLICY = 'https://aoifuture.com/news/editorial-policy/';
const EDITION_DATE = '2026-11-25';
const EDITION_ID = '2026-11-25-2200';
const GENERATED_AT = '2026-11-25T22:00:00+09:00';

const AXES = [
  { slug: 'ai-math-proof-verification', title: 'AI Math Proof Verification', axis_id: 3 },
  { slug: 'physical-layer-security-genai-covert', title: 'Physical Layer Security & GenAI Covert', axis_id: 4 },
  { slug: 'ai-agent-economy-trust-tradeoff', title: 'AI Agent Economy Trust Tradeoff', axis_id: 5 },
  { slug: 'llm-eval-contamination', title: 'LLM Eval Contamination', axis_id: 6 },
  { slug: 'llm-domain-eval-robustness', title: 'LLM Domain Eval Robustness', axis_id: 7 },
  { slug: 'genai-provenance-audit', title: 'GenAI Provenance Audit', axis_id: 8 },
  { slug: 'llm-structural-limits-eval-validity', title: 'LLM Structural Limits & Eval Validity', axis_id: 9 },
  { slug: 'multimodal-domain-ai-trends', title: 'Multimodal Domain AI Trends', axis_id: 10 },
];

const ctxId = (slug) => `ctx-${slug}`;
const sigId = (slug) => `sig-fsa-bootstrap-${slug}`;

const contexts = AXES.map((axis) => {
  const sid = sigId(axis.slug);
  const resulting_view = `FSA研究軸 #${axis.axis_id} を /news/context/${axis.slug}/ で追跡する方針を固定した。`;
  return {
    schema_version: 'aoi.news.context.v1',
    id: ctxId(axis.slug),
    slug: axis.slug,
    publication_status: 'review-only',
    title: axis.title,
    current_view: resulting_view,
    updated_at: GENERATED_AT,
    operator_context: {
      evidence: '編集方針に沿い、一次ソースのdeltaのみをこの軸へ紐付ける。',
      unresolved: '初版はストリーム骨格のみ。実ニュース由来のdeltaは未投入。',
    },
    supporting_signal_ids: [sid],
    revisions: [
      {
        id: `rev-${axis.slug}-001`,
        changed_at: GENERATED_AT,
        change_reason: 'FSA公開軸に対応するContextストリームの初期骨格を置いた（review-only）。',
        resulting_view,
        evidence_signal_ids: [sid],
      },
    ],
  };
});

const edition = {
  schema_version: 'aoi.news.edition.v1',
  edition_id: EDITION_ID,
  edition_date: EDITION_DATE,
  publication_status: 'review-only',
  title: '検証用 AOIFUTURE News: FSA Context ストリーム骨格',
  dek: '本番公開を意図しない。8本のFSA軸Contextとwatch Signalの参照クロージャ検証用。',
  edition_note: '各軸は編集方針ページを根拠にストリーム枠だけを立ち上げ、外部ニュースの捏造はしない。',
  generated_at: GENERATED_AT,
  published_at: GENERATED_AT,
  coverage_kind: 'selection-snapshot',
  coverage_observed_at: GENERATED_AT,
  topics: [
    {
      id: 'research',
      label_en: 'Research',
      label_ja: '研究',
      description: 'FSA軸の更新追跡。',
    },
  ],
  items: AXES.map((axis, index) => {
    const cid = ctxId(axis.slug);
    const sid = sigId(axis.slug);
    return {
      id: sid,
      role: 'watch',
      language: 'ja',
      title: `${axis.title} — Contextストリーム起動`,
      source_title: 'AOIFUTURE News Editorial policy',
      source_url: POLICY,
      source_domain: 'aoifuture.com',
      source_kind: 'official',
      source_fact:
        `AOIFUTURE Newsは、FSA研究軸「${axis.title}」（id ${axis.axis_id}）を /news/context/${axis.slug}/ で継続追跡する。初期状態はレビュー専用。`,
      published_at: GENERATED_AT,
      observed_at: GENERATED_AT,
      selection_reason: 'FSA公開軸のContext参照クロージャを検証するためのbootstrap watch。',
      aoi_note: 'deltaは新着があるときだけ提案し、無新着は沈黙する。',
      caveat: '一次ソースは編集方針の固定記述。外部記事の事実は含まない。',
      change: { kind: 'new' },
      context_ids: [cid],
      topics: ['research'],
      verification: { status: 'verified', checked_at: GENERATED_AT },
    };
  }),
};

const validation = validatePublicCatalog([edition], contexts);
const report = { edition_id: EDITION_ID, contexts: contexts.length, validation };
console.log(JSON.stringify(report, null, 2));
if (!validation.ok) process.exit(1);

if (!write) {
  console.error('Dry run OK; pass --write to create content files.');
  process.exit(0);
}

const editionPath = resolve(root, `src/content/news/editions/${EDITION_ID}.json`);
writeFileSync(editionPath, JSON.stringify(edition, null, 2) + '\n', 'utf8');

for (const ctx of contexts) {
  const path = resolve(root, `src/content/news/contexts/${ctx.slug}.json`);
  if (existsSync(path)) {
    console.error(`Refusing to overwrite ${path}`);
    process.exit(2);
  }
  writeFileSync(path, JSON.stringify(ctx, null, 2) + '\n', 'utf8');
}
console.error(`Wrote ${editionPath} and ${contexts.length} context files.`);