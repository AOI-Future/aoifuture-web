// F3: a context whose history cites a Signal of a withdrawn Edition still builds (the evidence
// resolves but is not rendered), in both modes; current support from it is rejected.
import { describe, expect, it } from 'vitest';
import { validateNewsCatalog } from '../src/lib/news/load-news';
import { automatedEdition, contextFor, withdraw } from './helpers/news-f3-edition.mjs';

// Signals and contexts must reference each other (reference closure).
const linked = <T extends { items: { context_ids: string[] }[] }>(edition: T): T => {
  edition.items[0].context_ids = ['f3-test-context'];
  return edition;
};
const listed = linked(automatedEdition('2026-12-22-0350', 'f3listed'));
const withdrawn = linked(withdraw(automatedEdition('2026-12-23-0350', 'f3gone')));

describe('withdrawn Editions in the catalog', () => {
  it('keeps historical evidence resolvable and excludes the Edition from the catalog', () => {
    for (const mode of ['review', 'production'] as const) {
      const catalog = validateNewsCatalog([listed, withdrawn], [contextFor(listed.items[0].id, withdrawn.items[0].id)], mode);
      expect(catalog.editions.map((edition) => edition.edition_id)).toEqual([listed.edition_id]);
      expect(catalog.contexts).toHaveLength(1);
    }
  });

  it('rejects a withdrawn Signal as current support', () => {
    expect(() => validateNewsCatalog([listed, withdrawn], [contextFor(withdrawn.items[0].id, listed.items[0].id)], 'production'))
      .toThrow(/withdrawn|Unresolved/);
  });
});
