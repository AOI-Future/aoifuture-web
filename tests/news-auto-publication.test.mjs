// F3 (FSA news-renewal design §6.3, §6.5): the news-auto checks for automated Edition PRs
// (label news-auto) and withdrawals (label news-retract), and the withdrawn Edition contract.
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { checkPublish, checkRetract, decide, RETRACT_KEYS } from '../scripts/news-auto-check.mjs';
import { validateEditionSnapshot, validatePublicCatalog } from '../scripts/news-contract/validator.mjs';

const read = (path) => JSON.parse(readFileSync(new URL(`../${path}`, import.meta.url), 'utf8'));
const ID = '2026-12-22-0350';
const EDITION = `src/content/news/editions/${ID}.json`;
const EVENTS = `src/content/news/events/${ID}.json`;

// A new public v2 Edition shaped like the FSA generator's output: the shipped 2026-12-05-1850
// without the D6 fields (aoi_note, lens hypothesis / movement), with new ids and dates.
function automatedEdition() {
  const base = read('src/content/news/editions/2026-12-05-1850.json');
  const ids = new Map(base.items.map((item, index) => [item.id, `item-${String(index + 1).padStart(2, '0')}-f3test${index}`]));
  const at = '2026-12-22T04:31:00+09:00';
  return {
    ...base,
    edition_id: ID, edition_date: '2026-12-22', generated_at: '2026-12-22T03:50:00+09:00', published_at: at,
    coverage_observed_at: '2026-12-22T03:50:00+09:00',
    items: base.items.map(({ aoi_note, ...item }) => ({ ...item, id: ids.get(item.id), change: { kind: 'new' }, observed_at: '2026-12-22T03:50:00+09:00', verification: { status: 'verified', checked_at: '2026-12-22T03:50:00+09:00' } })),
    axes: base.axes.map(({ hypothesis, movement, movement_reason, ...axis }) => ({ ...axis, item_ids: axis.item_ids.map((id) => ids.get(id)) })),
  };
}
function publishedEvent(edition) {
  return [{
    schema_version: 'aoi.news.edition-event.v1', event_id: `aoi-news-${ID}-r001`, edition_id: ID, edition_date: edition.edition_date,
    revision: 1, event_kind: 'edition-published', title: edition.title, summary: edition.dek ?? edition.title,
    published_at: edition.published_at, edition_url: `https://aoifuture.com/news/${ID}/`, changed_signal_ids: edition.items.map((item) => item.id),
  }];
}
const files = (edition, events) => ({ [EDITION]: JSON.stringify(edition), [EVENTS]: JSON.stringify(events) });
const added = [{ status: 'A', path: EDITION }, { status: 'A', path: EVENTS }];
const publish = (overrides = {}) => {
  const edition = overrides.edition ?? automatedEdition();
  const content = files(edition, overrides.events ?? publishedEvent(edition));
  return checkPublish({ changes: overrides.changes ?? added, branch: overrides.branch ?? `news/auto/${ID}`, read: (path) => content[path] });
};
const withdraw = (edition) => ({ ...edition, publication_status: 'withdrawn', withdrawn_at: '2026-12-22T09:00:00+09:00', withdrawal_note: '出典の内容と合わない記述が見つかったため、この号を取り下げました。' });

describe('news-auto publish (label news-auto)', () => {
  it('accepts exactly one new public Edition and its revision-1 event', () => {
    expect(validateEditionSnapshot(automatedEdition()).errors).toEqual([]);
    expect(publish()).toEqual([]);
    const content = files(automatedEdition(), publishedEvent(automatedEdition()));
    expect(decide({ files: [EDITION, EVENTS], labels: ['news-auto'], changes: added, branch: `news/auto/${ID}`, read: (path) => content[path] }))
      .toEqual({ mode: 'publish', errors: [] });
  });

  it('rejects other branches, other paths, modified files and missing events', () => {
    expect(publish({ branch: 'feature/x' })[0]).toMatch(/news\/auto/);
    expect(publish({ branch: 'news/auto/2026-12-23-0350' }).join()).toMatch(/must add/);
    expect(publish({ changes: [...added, { status: 'M', path: 'src/pages/news/index.astro' }] })[0]).toMatch(/may only add/);
    expect(publish({ changes: [{ status: 'M', path: EDITION }, added[1]] })[0]).toMatch(/new file/);
    expect(publish({ changes: [added[0]] })[0]).toMatch(/must add .*events/);
    expect(publish({ events: [] }).join()).toMatch(/exactly one event/);
  });

  it('rejects review-only, D6 fields, non-new items and private markers', () => {
    expect(publish({ edition: { ...automatedEdition(), publication_status: 'review-only' } }).join()).toMatch(/publication_status public/);
    const withNote = automatedEdition();
    withNote.items[0].aoi_note = 'AOI の見立て';
    expect(publish({ edition: withNote }).join()).toMatch(/aoi_note is Nexus-only/);
    const withHypothesis = automatedEdition();
    withHypothesis.axes[0].hypothesis = '作業仮説';
    expect(publish({ edition: withHypothesis }).join()).toMatch(/hypothesis is Nexus-only/);
    const corrected = automatedEdition();
    corrected.items[0].change = { kind: 'updated' };
    expect(publish({ edition: corrected }).join()).toMatch(/change.kind must be new/);
    const leaky = automatedEdition();
    leaky.items[0].source_fact = `${leaky.items[0].source_fact} /var/folders/x`;
    expect(publish({ edition: leaky }).join()).toMatch(/private marker/);
  });

  it('rejects an event that does not match the Edition', () => {
    const edition = automatedEdition();
    const [event] = publishedEvent(edition);
    expect(publish({ events: [{ ...event, revision: 2, event_id: `aoi-news-${ID}-r002` }] }).join()).toMatch(/revision 1/);
    expect(publish({ events: [{ ...event, published_at: '2026-12-22T05:00:00+09:00' }] }).join()).toMatch(/publication_time/);
  });
});

describe('news-auto retract (label news-retract)', () => {
  const base = automatedEdition();
  const retract = (head, overrides = {}) => checkRetract({
    changes: overrides.changes ?? [{ status: 'M', path: EDITION }],
    branch: overrides.branch ?? `news/fix/retract-${ID}`,
    readBase: () => JSON.stringify(overrides.base ?? base),
    readHead: () => JSON.stringify(head),
  });

  it('accepts a withdrawal that changes only the withdrawal keys', () => {
    expect(RETRACT_KEYS).toEqual(['publication_status', 'withdrawn_at', 'withdrawal_note']);
    expect(retract(withdraw(base))).toEqual([]);
  });

  it('rejects other edits, other files, non-public bases and wrong branches', () => {
    expect(retract({ ...withdraw(base), title: '別の題' }).join()).toMatch(/may change only/);
    expect(retract(withdraw(base), { changes: [{ status: 'M', path: EDITION }, { status: 'A', path: 'src/content/news/editions/x.json' }] })[0]).toMatch(/may only modify/);
    expect(retract(withdraw(base), { base: { ...base, publication_status: 'review-only' } }).join()).toMatch(/only a public Edition/);
    expect(retract(withdraw(base), { branch: `news/auto/${ID}` })[0]).toMatch(/news\/fix\/retract-/);
    expect(retract({ ...base }).join()).toMatch(/set publication_status withdrawn/);
    const { withdrawal_note, ...noNote } = withdraw(base);
    expect(retract(noNote).join()).toMatch(/withdrawal_semantics/);
  });
});

describe('withdrawn Edition contract', () => {
  it('requires withdrawn_at after published_at and a note, and only on withdrawn Editions', () => {
    expect(validateEditionSnapshot(withdraw(automatedEdition())).errors).toEqual([]);
    const early = { ...withdraw(automatedEdition()), withdrawn_at: '2026-12-22T01:00:00+09:00' };
    expect(validateEditionSnapshot(early).errors.map((entry) => entry.code)).toContain('withdrawal_time_order');
    const stray = { ...automatedEdition(), withdrawal_note: 'x' };
    expect(validateEditionSnapshot(stray).errors.map((entry) => entry.code)).toContain('withdrawal_semantics');
    const v1 = read('src/content/news/editions/2026-12-03-0637.json');
    if (v1.schema_version === 'aoi.news.edition.v1') {
      expect(validateEditionSnapshot({ ...v1, publication_status: 'withdrawn' }).ok).toBe(false);
    }
  });

  it('does not let a context keep a withdrawn Edition as current support', () => {
    const edition = withdraw(automatedEdition());
    const context = {
      schema_version: 'aoi.news.context.v1', id: 'f3-test-context', slug: 'f3-test-context', publication_status: 'public',
      title: 'テスト', current_view: 'テスト', updated_at: '2026-12-22T05:00:00+09:00',
      supporting_signal_ids: [edition.items[0].id],
      revisions: [{ id: 'f3-test-rev', changed_at: '2026-12-22T05:00:00+09:00', change_reason: 'テスト', resulting_view: 'テスト', evidence_signal_ids: [edition.items[0].id] }],
    };
    const codes = validatePublicCatalog([edition], [context]).errors.map((entry) => entry.code);
    expect(codes).toContain('withdrawn_current_support');
  });
});
