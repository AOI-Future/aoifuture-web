// Fixtures for F3 (automated Editions and withdrawals): a new public v2 Edition shaped like the FSA
// generator's output — the shipped 2026-12-05-1850 without the D6 fields, with new ids and dates.
import { readFileSync } from 'node:fs';

export const read = (path) => JSON.parse(readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8'));

export function automatedEdition(id = '2026-12-22-0350', tag = 'f3test') {
  const base = read('src/content/news/editions/2026-12-05-1850.json');
  const ids = new Map(base.items.map((item, index) => [item.id, `item-${String(index + 1).padStart(2, '0')}-${tag}${index}`]));
  const day = id.slice(0, 10);
  const at = `${day}T04:31:00+09:00`;
  const observed = `${day}T03:50:00+09:00`;
  return {
    ...base,
    edition_id: id, edition_date: day, generated_at: observed, published_at: at, coverage_observed_at: observed,
    items: base.items.map(({ aoi_note, ...item }) => ({ ...item, id: ids.get(item.id), change: { kind: 'new' }, observed_at: observed, verification: { status: 'verified', checked_at: observed } })),
    axes: base.axes.map(({ hypothesis, movement, movement_reason, ...axis }) => ({ ...axis, item_ids: axis.item_ids.map((itemId) => ids.get(itemId)) })),
  };
}

export const withdraw = (edition) => ({
  ...edition, publication_status: 'withdrawn', withdrawn_at: `${edition.edition_date}T09:00:00+09:00`,
  withdrawal_note: '出典の内容と合わない記述が見つかったため、この号を取り下げました。',
});

export function contextFor(currentSignalId, historicalSignalId) {
  return {
    schema_version: 'aoi.news.context.v1', id: 'f3-test-context', slug: 'f3-test-context', publication_status: 'public',
    title: 'テスト', current_view: 'テスト', updated_at: '2026-12-22T05:00:00+09:00',
    supporting_signal_ids: [currentSignalId],
    revisions: [{ id: 'f3-test-rev', changed_at: '2026-12-22T05:00:00+09:00', change_reason: 'テスト', resulting_view: 'テスト', evidence_signal_ids: [historicalSignalId] }],
  };
}
