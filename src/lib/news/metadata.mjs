import { displayEditionTitle } from './display-title.mjs';

const ORIGIN = 'https://aoifuture.com';
const schema = (type, values) => ({
  '@context': 'https://schema.org',
  '@type': type,
  ...values,
});

const itemList = (entries) => ({
  '@type': 'ItemList',
  numberOfItems: entries.length,
  itemListElement: entries.map((entry, index) => ({
    '@type': 'ListItem',
    position: index + 1,
    ...entry,
  })),
});

export function buildEditionMetadata(edition, latestReviewedAt) {
  if (typeof latestReviewedAt !== 'string' || Number.isNaN(Date.parse(latestReviewedAt))) {
    throw new Error('Dated Edition metadata requires a validated reviewed revision event timestamp');
  }
  const url = `${ORIGIN}/news/${edition.edition_id}/`;
  return schema('CollectionPage', {
    name: displayEditionTitle(edition.title),
    description: edition.dek ?? displayEditionTitle(edition.title),
    url,
    datePublished: edition.published_at,
    dateModified: latestReviewedAt,
    temporalCoverage: edition.coverage_kind === 'selection-window'
      ? `${edition.coverage_start_at}/${edition.coverage_end_at}`
      : edition.coverage_observed_at,
    mainEntity: itemList(edition.items.map((signal) => ({
      name: signal.title,
      url: `${url}#edition-${edition.edition_id}-${signal.id}`,
    }))),
  });
}

export function buildEditorialPolicyMetadata() {
  return schema('WebPage', {
    name: 'AOIFUTURE News 編集方針',
    description: 'AOIFUTURE Newsが何を選び、何を見送り、不確実性と訂正をどう扱うかを公開します。',
    url: `${ORIGIN}/news/editorial-policy/`,
  });
}

// A withdrawn Edition keeps its URL with a notice only (FSA news-renewal design §6.5).
export function buildWithdrawnEditionMetadata(withdrawn) {
  return schema('WebPage', {
    name: `AOIFUTURE News ${withdrawn.edition_date}版（取り下げ）`,
    description: withdrawn.withdrawal_note,
    url: `${ORIGIN}/news/${withdrawn.edition_id}/`,
    datePublished: withdrawn.published_at,
    dateModified: withdrawn.withdrawn_at,
  });
}

export function buildIndexMetadata(catalog) {
  return schema('CollectionPage', {
    name: 'AOIFUTURE News',
    description: 'Finite, source-first AOIFUTURE News Editions.',
    url: `${ORIGIN}/news/`,
    mainEntity: itemList(catalog.editions.map((edition) => ({
      name: displayEditionTitle(edition.title),
      url: `${ORIGIN}/news/${edition.edition_id}/`,
    }))),
  });
}

export function buildArchiveMetadata(catalog) {
  const entries = [
    ...catalog.editions.map((edition) => ({
      name: displayEditionTitle(edition.title),
      url: `${ORIGIN}/news/${edition.edition_id}/`,
    })),
    ...catalog.contexts.map((context) => ({
      name: context.title,
      url: `${ORIGIN}/news/context/${context.slug}/`,
    })),
  ];
  return schema('CollectionPage', {
    name: 'AOIFUTURE News index',
    description: 'Bounded entry points for finite, source-first Rolling Editions and Active Contexts.',
    url: `${ORIGIN}/news/archive/`,
    mainEntity: itemList(entries),
  });
}

export function buildContextMetadata(context, catalog) {
  const signalById = new Map(catalog.editions.flatMap((edition) => (
    edition.items.map((signal) => [signal.id, signal])
  )));
  const citations = context.supporting_signal_ids.map((id) => signalById.get(id));
  if (citations.some((signal) => !signal)) {
    throw new Error(`Active Context ${context.id} has unresolved public supporting references`);
  }
  return schema('WebPage', {
    name: context.title,
    description: context.current_view,
    url: `${ORIGIN}/news/context/${context.slug}/`,
    dateModified: context.updated_at,
    citation: citations.map((signal) => ({
      '@type': 'CreativeWork',
      name: signal.source_title,
      url: signal.source_url,
    })),
  });
}