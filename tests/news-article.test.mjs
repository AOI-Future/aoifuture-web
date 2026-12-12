import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { siteOf, validateArticle } from '../scripts/news-contract/validator.mjs';

const fixture = JSON.parse(readFileSync(new URL('../fixtures/news-contract/non-production/article.json', import.meta.url), 'utf8'));
const clone = () => structuredClone(fixture);
const codes = (article) => validateArticle(article).errors.map((e) => e.code);

describe('aoi.news.article.v1', () => {
  it('accepts the non-production sample', () => {
    expect(validateArticle(fixture)).toEqual({ ok: true, errors: [] });
  });

  it('has no place for the AOI view, hypotheses or confidence (they stay in AOI Nexus)', () => {
    for (const field of ['view', 'view_note', 'hypothesis', 'confidence']) {
      const a = clone();
      a[field] = { text: 'x' };
      expect(validateArticle(a).errors).toContainEqual(expect.objectContaining({ path: `/article/${field}`, message: 'unknown field' }));
    }
  });

  it('rejects unknown fields and non-boolean primary', () => {
    const a = clone();
    a.model = 'x';
    a.sources[0].primary = 'yes';
    const result = validateArticle(a);
    expect(result.ok).toBe(false);
    expect(result.errors.map((e) => e.message)).toEqual(expect.arrayContaining(['unknown field', 'must be a boolean']));
  });

  it('requires three independent sites and a primary source', () => {
    const a = clone();
    a.sources[2].url = 'https://blog.example.com/eval';
    a.sources[2].domain = 'blog.example.com';
    expect(codes(a)).toContain('article_independent_sources');
    const b = clone();
    for (const s of b.sources) s.primary = false;
    expect(codes(b)).toContain('article_primary_source');
    const c = clone();
    c.sources[2].primary = true;
    expect(codes(c)).toContain('primary_kind');
  });

  it('ties body, claims, anchors and sources together', () => {
    const a = clone();
    a.body = a.body.replace('[c1]', '');
    expect(codes(a)).toEqual(expect.arrayContaining(['uncited_paragraph', 'claim_not_in_body']));
    const b = clone();
    b.body += '\n\n余計な段落。[c9]';
    expect(codes(b)).toContain('unresolved_claim');
    const c = clone();
    c.claims[0].anchors[0].source_id = 's2';
    expect(codes(c)).toContain('anchor_source');
    const d = clone();
    d.claims[2].source_ids = ['s2'];
    d.claims[2].anchors[0].source_id = 's2';
    expect(codes(d)).toContain('uncited_source');
  });

  it('keeps links out of the body and checks source URLs', () => {
    const a = clone();
    a.body += '\n\n詳しくは https://example.com を参照。[c1]';
    expect(codes(a)).toContain('body_link');
    const b = clone();
    b.sources[0].url = 'https://example.com/papers/contamination?utm_source=x';
    expect(codes(b)).toContain('url_not_normalized');
    const c = clone();
    c.sources[0].domain = 'other.com';
    expect(codes(c)).toContain('source_domain_mismatch');
  });

  it('checks dates, lens and correction semantics', () => {
    const a = clone();
    a.article_id = '2026-12-14-eval-contamination';
    expect(codes(a)).toContain('article_date_coherence');
    const b = clone();
    b.lens_id = 'no-such-lens';
    expect(codes(b)).toContain('unknown_axis');
    const c = clone();
    c.change = { kind: 'corrected' };
    expect(codes(c)).toContain('correction_semantics');
    const d = clone();
    d.change = { kind: 'withdrawn' };
    expect(codes(d)).toContain('withdrawn_semantics');
  });

  it('groups hosts by registrable site', () => {
    expect(siteOf('www.example.com')).toBe('example.com');
    expect(siteOf('docs.example.com')).toBe('example.com');
    expect(siteOf('news.example.co.jp')).toBe('example.co.jp');
    expect(siteOf('arxiv.org')).toBe('arxiv.org');
  });
});
