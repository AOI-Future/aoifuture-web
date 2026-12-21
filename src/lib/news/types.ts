export type NewsSourceKind =
  | 'official'
  | 'documentation'
  | 'release'
  | 'repository'
  | 'paper'
  | 'advisory'
  | 'regulator'
  | 'original-reporting'
  | 'analysis';

export type NewsSignalRole = 'lead' | 'major' | 'brief' | 'detour' | 'watch';
export type NewsVerificationStatus = 'verified' | 'source-unavailable' | 'withdrawn';
export type NewsPublicationStatus = 'public' | 'review-only';
/** Editions only: a published Edition can be withdrawn (FSA news-renewal design §6.5). */
export type NewsEditionStatus = NewsPublicationStatus | 'withdrawn';
export type NewsPublicationMode = 'review' | 'production';

export interface NewsSignal {
  id: string;
  title: string;
  source_url: string;
  source_title: string;
  source_domain: string;
  source_kind: NewsSourceKind;
  language: 'ja' | 'en' | 'other';
  published_at?: string;
  observed_at: string;
  context_ids: string[];
  change?: {
    kind: 'new' | 'updated' | 'corrected' | 'superseded' | 'withdrawn';
    previous_signal_ids?: string[];
  };
  source_fact: string;
  selection_reason: string;
  /** Optional since 2026-12-12: new editions omit AOI's note (kept in the private AOI Nexus). */
  aoi_note?: string;
  /** v2: single AOI note. When present it replaces aoi_note/selection_reason on the page. */
  note?: string;
  caveat?: string;
  topics: string[];
  role: NewsSignalRole;
  verification: {
    status: NewsVerificationStatus;
    checked_at: string;
  };
  corrected_at?: string;
  correction_note?: string;
}

export interface NewsTopic {
  id: string;
  label_ja: string;
  label_en?: string;
  description?: string;
}

export type NewsAxisMovement = 'strengthened' | 'weakened' | 'unchanged';

export interface NewsAxis {
  axis_id: string;
  label: string;
  core_question: string;
  /** Optional since 2026-12-12: hypotheses and their movement stay in the private AOI Nexus; older editions keep them. */
  hypothesis?: string;
  movement?: NewsAxisMovement;
  movement_reason?: string;
  item_ids: string[];
  counter_signals: string[];
  unknowns: string[];
  next_watch: string[];
}

export interface NewsAxisCandidate {
  label: string;
  item_ids: string[];
  rationale: string;
}

interface NewsEditionBase {
  schema_version: 'aoi.news.edition.v1' | 'aoi.news.edition.v2';
  /** v2 only */
  headline_ja?: string;
  /** v2 only */
  axes?: NewsAxis[];
  /** v2 only */
  axis_candidates?: NewsAxisCandidate[];
  edition_id: string;
  edition_date: string;
  publication_status: NewsEditionStatus;
  generated_at: string;
  published_at: string;
  corrected_at?: string;
  /** Only when publication_status is withdrawn. */
  withdrawn_at?: string;
  /** Only when publication_status is withdrawn: the public one-sentence reason. */
  withdrawal_note?: string;
  title: string;
  dek?: string;
  edition_note?: string;
  items: NewsSignal[];
  topics: NewsTopic[];
}

export type NewsEdition = NewsEditionBase & (
  | {
    coverage_kind: 'selection-window';
    coverage_start_at: string;
    coverage_end_at: string;
    coverage_observed_at?: never;
  }
  | {
    coverage_kind: 'selection-snapshot';
    coverage_observed_at: string;
    coverage_start_at?: never;
    coverage_end_at?: never;
  }
);

export interface NewsContextRevision {
  id: string;
  changed_at: string;
  change_reason: string;
  resulting_view: string;
  evidence_signal_ids: string[];
}

export interface NewsOperatorContext {
  capability?: string;
  authority?: string;
  control?: string;
  evidence?: string;
  cost_route?: string;
  operational_impact?: string;
  unresolved?: string;
}

export interface NewsContext {
  schema_version: 'aoi.news.context.v1';
  id: string;
  slug: string;
  publication_status: NewsPublicationStatus;
  title: string;
  current_view: string;
  updated_at: string;
  operator_context?: NewsOperatorContext;
  supporting_signal_ids: string[];
  revisions: NewsContextRevision[];
}

/** What a withdrawn Edition still shows at its URL: no items, no title, only the notice. */
export interface NewsWithdrawnEdition {
  edition_id: string;
  edition_date: string;
  published_at: string;
  withdrawn_at: string;
  withdrawal_note: string;
}

export interface NewsCatalog {
  editions: NewsEdition[];
  contexts: NewsContext[];
}

export type NewsEditionEventKind =
  | 'edition-published'
  | 'signals-added'
  | 'signal-corrected'
  | 'signal-source-unavailable'
  | 'signal-withdrawn'
  | 'edition-note-updated';

export interface NewsEditionEvent {
  schema_version: 'aoi.news.edition-event.v1';
  event_id: string;
  edition_id: string;
  edition_date: string;
  revision: number;
  event_kind: NewsEditionEventKind;
  title: string;
  summary: string;
  published_at: string;
  edition_url: string;
  changed_signal_ids: string[];
}

export interface NewsSignalReference {
  editionId: string;
  editionDate: string;
  signal: NewsSignal;
}
