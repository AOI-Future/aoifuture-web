import { isIP } from 'node:net';
import editionSchema from '../../schemas/aoi-news-edition-v1.schema.json' with { type: 'json' };
import editionV2Schema from '../../schemas/aoi-news-edition-v2.schema.json' with { type: 'json' };
import axesRegistry from '../../src/content/news/axes.json' with { type: 'json' };
import contextSchema from '../../schemas/aoi-news-context-v1.schema.json' with { type: 'json' };
import receiptSchema from '../../schemas/aoi-news-source-read-v1.schema.json' with { type: 'json' };
import editionEventSchema from '../../schemas/aoi-news-edition-event-v1.schema.json' with { type: 'json' };
import reviewCandidateSchema from '../../schemas/aoi-news-review-candidate-v1.schema.json' with { type: 'json' };
import publicPromotionApprovalSchema from '../../schemas/aoi-news-public-promotion-approval-v1.schema.json' with { type: 'json' };
import articleSchema from '../../schemas/aoi-news-article-v1.schema.json' with { type: 'json' };

const schemas = {
  edition: editionSchema,
  context: contextSchema,
  receipt: receiptSchema,
  editionEvent: editionEventSchema,
  reviewCandidate: reviewCandidateSchema,
  publicPromotionApproval: publicPromotionApprovalSchema,
  article: articleSchema,
};

const error = (code, path, message) => ({ code, path, message });
const pathJoin = (base, key) => `${base}/${String(key).replaceAll('~', '~0').replaceAll('/', '~1')}`;
const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const canonical = (value) => {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (isObject(value)) return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${canonical(value[key])}`).join(',')}}`;
  return JSON.stringify(value);
};
const unique = (values) => new Set(values.map(canonical)).size === values.length;
const validDate = (value) => typeof value === 'string'
  && /^\d{4}-\d{2}-\d{2}$/.test(value)
  && !Number.isNaN(Date.parse(`${value}T00:00:00Z`))
  && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;
const validDateTime = (value) => typeof value === 'string'
  && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(value)
  && validDate(value.slice(0, 10))
  && !Number.isNaN(Date.parse(value));
export const validEditionId = (value) => typeof value === 'string'
  && /^\d{4}-\d{2}-\d{2}(?:-(?:[01]\d|2[0-3])[0-5]\d)?$/.test(value)
  && validDate(value.slice(0, 10));

function resolveRef(schema, ref) {
  if (!ref.startsWith('#/')) throw new Error(`Unsupported schema reference: ${ref}`);
  return ref.slice(2).split('/').reduce((node, segment) => node[segment.replaceAll('~1', '/').replaceAll('~0', '~')], schema);
}

function validateSchemaNode(value, node, schema, path, errors) {
  if (node.$ref) return validateSchemaNode(value, resolveRef(schema, node.$ref), schema, path, errors);
  if (Object.hasOwn(node, 'const') && value !== node.const) errors.push(error('schema', path, `must equal ${JSON.stringify(node.const)}`));
  if (node.enum && !node.enum.includes(value)) errors.push(error('schema', path, `must be one of ${node.enum.join(', ')}`));

  if (node.type === 'object') {
    if (!isObject(value)) {
      errors.push(error('schema', path, 'must be an object'));
      return;
    }
    const properties = node.properties ?? {};
    for (const key of node.required ?? []) {
      if (!Object.hasOwn(value, key)) errors.push(error('schema', pathJoin(path, key), 'is required'));
    }
    if (node.additionalProperties === false) {
      for (const key of Object.keys(value)) {
        if (!Object.hasOwn(properties, key)) errors.push(error('schema', pathJoin(path, key), 'unknown field'));
      }
    }
    if (node.minProperties !== undefined && Object.keys(value).length < node.minProperties) {
      errors.push(error('schema', path, `must have at least ${node.minProperties} properties`));
    }
    for (const [key, child] of Object.entries(properties)) {
      if (Object.hasOwn(value, key)) validateSchemaNode(value[key], child, schema, pathJoin(path, key), errors);
    }
  } else if (node.type === 'array') {
    if (!Array.isArray(value)) {
      errors.push(error('schema', path, 'must be an array'));
      return;
    }
    if (node.minItems !== undefined && value.length < node.minItems) errors.push(error('schema', path, `must have at least ${node.minItems} items`));
    if (node.maxItems !== undefined && value.length > node.maxItems) errors.push(error('schema', path, `must have at most ${node.maxItems} items`));
    if (node.uniqueItems && !unique(value)) errors.push(error('schema', path, 'must contain unique items'));
    if (node.items) value.forEach((child, index) => validateSchemaNode(child, node.items, schema, pathJoin(path, index), errors));
  } else if (node.type === 'integer') {
    if (!Number.isInteger(value)) {
      errors.push(error('schema', path, 'must be an integer'));
      return;
    }
    if (node.minimum !== undefined && value < node.minimum) errors.push(error('schema', path, `must be at least ${node.minimum}`));
  } else if (node.type === 'number') {
    if (typeof value !== 'number' || !Number.isFinite(value)) {
      errors.push(error('schema', path, 'must be a finite number'));
      return;
    }
    if (node.minimum !== undefined && value < node.minimum) errors.push(error('schema', path, `must be at least ${node.minimum}`));
  } else if (node.type === 'boolean') {
    if (typeof value !== 'boolean') errors.push(error('schema', path, 'must be a boolean'));
  } else if (node.type === 'string') {
    if (typeof value !== 'string') {
      errors.push(error('schema', path, 'must be a string'));
      return;
    }
    if (node.minLength !== undefined && [...value].length < node.minLength) errors.push(error('schema', path, `must contain at least ${node.minLength} characters`));
    if (node.maxLength !== undefined && [...value].length > node.maxLength) errors.push(error('schema', path, `must contain at most ${node.maxLength} characters`));
    if (node.pattern && !new RegExp(node.pattern, 'u').test(value)) errors.push(error('schema', path, `must match ${node.pattern}`));
    if (node.format === 'date' && !validDate(value)) errors.push(error('schema', path, 'must be an RFC 3339 date'));
    if (node.format === 'date-time' && !validDateTime(value)) errors.push(error('schema', path, 'must be an RFC 3339 date-time'));
    if (node.format === 'uri') {
      try { new URL(value); } catch { errors.push(error('schema', path, 'must be an absolute URI')); }
    }
  }
}

export const EDITION_V2 = 'aoi.news.edition.v2';
export const AXIS_MOVEMENTS = Object.freeze(['strengthened', 'weakened', 'unchanged']);
const knownAxisIds = new Set(axesRegistry.axes.map((axis) => axis.id));

function schemaFor(kind, value) {
  if (kind === 'edition' && isObject(value) && value.schema_version === EDITION_V2) return editionV2Schema;
  return schemas[kind];
}

export function validateDocument(kind, value, path = '') {
  const errors = [];
  const schema = schemaFor(kind, value);
  validateSchemaNode(value, schema, schema, path, errors);
  return result(errors);
}

const trackingNames = new Set(['fbclid', 'gclid', 'dclid', 'mc_cid', 'mc_eid', '_hsenc', '_hsmi']);
export function normalizeSourceUrl(value) {
  const url = new URL(value);
  for (const key of [...url.searchParams.keys()]) {
    if (key.toLowerCase().startsWith('utm_') || trackingNames.has(key.toLowerCase())) url.searchParams.delete(key);
  }
  const entries = [...url.searchParams.entries()].sort(([ak, av], [bk, bv]) => ak.localeCompare(bk) || av.localeCompare(bv));
  url.search = '';
  for (const [key, item] of entries) url.searchParams.append(key, item);
  url.hash = '';
  return url.toString();
}

export function normalizeEditionForImport(raw) {
  const edition = structuredClone(raw);
  for (const key of ['coverage_start_at', 'coverage_end_at', 'coverage_observed_at']) {
    if (edition[key] === null) delete edition[key];
  }
  if (Array.isArray(edition.items)) {
    edition.items = edition.items.map((item) => {
      const normalized = { ...item };
      if (typeof normalized.source_url === 'string') {
        try {
          normalized.source_url = normalizeSourceUrl(normalized.source_url);
          normalized.source_domain = new URL(normalized.source_url).hostname.toLowerCase();
        } catch {
          // Validation reports malformed URLs after preserving the original input.
        }
      }
      return normalized;
    });
  }
  return edition;
}

function privateHost(hostname) {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) return true;
  const family = isIP(host);
  if (family === 4) {
    const [a, b] = host.split('.').map(Number);
    return a === 0 || a === 10 || a === 127 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || a >= 224;
  }
  if (family === 6) {
    if (host.startsWith('::ffff:')) return true;
    return host === '::' || host === '::1' || host.startsWith('fc') || host.startsWith('fd') || host.startsWith('ff') || /^fe[89ab]/.test(host);
  }
  return false;
}

function checkPublicUrl(value, path, errors, { sameOrigin = false } = {}) {
  let url;
  try { url = new URL(value); } catch { return; }
  if (url.protocol !== 'https:') errors.push(error('url_scheme', path, 'only https URLs are allowed'));
  if (url.username || url.password) errors.push(error('url_credentials', path, 'embedded credentials are forbidden'));
  if (privateHost(url.hostname)) errors.push(error('url_private_host', path, 'loopback, private, link-local, and internal hosts are forbidden'));
  if (sameOrigin && url.origin !== 'https://aoifuture.com') errors.push(error('image_not_same_origin', path, 'image must use the AOIFUTURE public origin'));
}

// A withdrawn Edition (FSA news-renewal design §6.5) keeps its URL with a notice only.
// withdrawn_at and withdrawal_note belong to that state and to no other.
export function checkWithdrawal(edition, path, errors) {
  const withdrawn = edition.publication_status === 'withdrawn';
  for (const key of ['withdrawn_at', 'withdrawal_note']) {
    if (withdrawn && !Object.hasOwn(edition, key)) errors.push(error('withdrawal_semantics', `${path}/${key}`, 'a withdrawn Edition requires withdrawn_at and withdrawal_note'));
    if (!withdrawn && Object.hasOwn(edition, key)) errors.push(error('withdrawal_semantics', `${path}/${key}`, `${key} is only allowed on a withdrawn Edition`));
  }
  if (withdrawn && edition.withdrawn_at && Date.parse(edition.withdrawn_at) <= Date.parse(edition.published_at)) {
    errors.push(error('withdrawal_time_order', `${path}/withdrawn_at`, 'withdrawn_at must be later than published_at'));
  }
}

function checkEdition(edition, path, errors) {
  if (!validEditionId(edition.edition_id) || edition.edition_date !== edition.edition_id.slice(0, 10)) {
    errors.push(error('edition_date_coherence', `${path}/edition_date`, 'edition_date must equal the valid calendar prefix of edition_id'));
  }
  checkWithdrawal(edition, path, errors);
  const hasStart = Object.hasOwn(edition, 'coverage_start_at');
  const hasEnd = Object.hasOwn(edition, 'coverage_end_at');
  const hasObserved = Object.hasOwn(edition, 'coverage_observed_at');
  let chronologyAt;
  if (!['selection-window', 'selection-snapshot'].includes(edition.coverage_kind)) {
    errors.push(error('coverage_kind', `${path}/coverage_kind`, 'coverage_kind must identify a supported selection evidence branch'));
  } else if (edition.coverage_kind === 'selection-window') {
    if (!hasStart || !hasEnd) errors.push(error('coverage_branch_missing', path, 'selection-window requires start and end'));
    if (hasObserved) errors.push(error('coverage_cross_branch_field', `${path}/coverage_observed_at`, 'selection-window forbids snapshot observation'));
    if (hasStart && hasEnd && Date.parse(edition.coverage_start_at) > Date.parse(edition.coverage_end_at)) {
      errors.push(error('coverage_window_order', `${path}/coverage_end_at`, 'coverage start must not be later than end'));
    }
    chronologyAt = edition.coverage_end_at;
  } else {
    if (!hasObserved) errors.push(error('coverage_branch_missing', path, 'selection-snapshot requires observation'));
    if (hasStart || hasEnd) errors.push(error('coverage_cross_branch_field', path, 'selection-snapshot forbids interval bounds'));
    chronologyAt = edition.coverage_observed_at;
  }
  if (chronologyAt && validDateTime(chronologyAt)) {
    const jstDate = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Tokyo', year: 'numeric', month: '2-digit', day: '2-digit',
    }).format(new Date(chronologyAt));
    if (jstDate !== edition.edition_date) errors.push(error('coverage_date_coherence', `${path}/edition_date`, 'coverage chronology JST date must equal edition_date'));
  }
  const leadCount = edition.items.filter((item) => item.role === 'lead').length;
  const detourCount = edition.items.filter((item) => item.role === 'detour').length;
  if (leadCount > 1) errors.push(error('role_cardinality', `${path}/items`, 'at most one lead is allowed'));
  if (detourCount > 1) errors.push(error('role_cardinality', `${path}/items`, 'at most one detour is allowed'));
  const topicIds = new Set(edition.topics.map((topic) => topic.id));
  if (topicIds.size !== edition.topics.length) errors.push(error('duplicate_topic_id', `${path}/topics`, 'topic IDs must be unique'));

  const correctionTimes = [];
  edition.items.forEach((item, index) => {
    const itemPath = `${path}/items/${index}`;
    checkPublicUrl(item.source_url, `${itemPath}/source_url`, errors);
    try {
      const normalized = normalizeSourceUrl(item.source_url);
      if (normalized !== item.source_url) errors.push(error('url_not_normalized', `${itemPath}/source_url`, 'known tracking parameters or fragments must be removed before validation'));
      if (new URL(item.source_url).hostname.toLowerCase() !== item.source_domain) {
        errors.push(error('source_domain_mismatch', `${itemPath}/source_domain`, 'source_domain must be derived from source_url'));
      }
    } catch { /* Schema error already reports malformed input. */ }
    if (item.image) checkPublicUrl(item.image.url, `${itemPath}/image/url`, errors, { sameOrigin: true });
    if (item.role === 'watch' && !item.caveat) errors.push(error('watch_requires_caveat', itemPath, 'watch items require a caveat'));
    if (item.verification.status === 'source-unavailable' && !item.caveat) errors.push(error('unavailable_requires_caveat', itemPath, 'source-unavailable items require a visible caveat'));
    const withdrawn = item.verification.status === 'withdrawn' || item.change?.kind === 'withdrawn';
    if (withdrawn) {
      if (['lead', 'major'].includes(item.role)) errors.push(error('withdrawn_role', `${itemPath}/role`, 'withdrawn items cannot be lead or major'));
      if (item.verification.status !== 'withdrawn' || item.change?.kind !== 'withdrawn') {
        errors.push(error('withdrawn_semantics', itemPath, 'withdrawal requires both withdrawn verification and withdrawn change state'));
      }
    }
    const corrected = item.change?.kind === 'corrected' || item.corrected_at || item.correction_note;
    if (corrected && (!item.corrected_at || !item.correction_note || item.change?.kind !== 'corrected')) {
      errors.push(error('correction_semantics', itemPath, 'material corrections require corrected_at, correction_note, and corrected change state'));
    }
    if (item.change?.kind === 'corrected' && item.corrected_at) {
      correctionTimes.push(item.corrected_at);
      if (Date.parse(item.corrected_at) <= Date.parse(edition.published_at)) {
        errors.push(error('correction_time_order', `${itemPath}/corrected_at`, 'Signal corrected_at must be later than Edition published_at'));
      }
    }
    for (const topicId of item.topics) {
      if (!topicIds.has(topicId)) errors.push(error('unresolved_topic_reference', `${itemPath}/topics`, `unknown topic ${topicId}`));
    }
    const previousIds = item.change?.previous_signal_ids ?? [];
    if (previousIds.length && !['corrected', 'superseded', 'withdrawn'].includes(item.change.kind)) {
      errors.push(error('invalid_lineage_kind', `${itemPath}/change/previous_signal_ids`, 'lineage is limited to correction, supersession, or withdrawal'));
    }
  });
  if (correctionTimes.length) {
    const latestCorrection = correctionTimes.sort((left, right) => Date.parse(left) - Date.parse(right)).at(-1);
    if (!edition.corrected_at || edition.corrected_at !== latestCorrection) {
      errors.push(error('edition_correction_coherence', `${path}/corrected_at`, 'Edition corrected_at must equal the latest corrected Signal timestamp'));
    }
  } else if (edition.corrected_at) {
    errors.push(error('edition_correction_coherence', `${path}/corrected_at`, 'Edition corrected_at requires a corrected public Signal'));
  }
  if (edition.schema_version === EDITION_V2) checkEditionAxes(edition, path, errors);
}

function checkEditionAxes(edition, path, errors) {
  const itemIds = new Set(edition.items.map((item) => item.id));
  const covered = new Set();
  const seenAxes = new Set();
  (edition.axes ?? []).forEach((axis, index) => {
    const axisPath = `${path}/axes/${index}`;
    if (seenAxes.has(axis.axis_id)) errors.push(error('duplicate_axis', `${axisPath}/axis_id`, `duplicate axis ${axis.axis_id}`));
    seenAxes.add(axis.axis_id);
    if (!knownAxisIds.has(axis.axis_id)) errors.push(error('unknown_axis', `${axisPath}/axis_id`, `axis ${axis.axis_id} is not defined in src/content/news/axes.json`));
    for (const itemId of axis.item_ids ?? []) {
      if (!itemIds.has(itemId)) errors.push(error('unresolved_axis_item', `${axisPath}/item_ids`, `unknown item ${itemId}`));
      covered.add(itemId);
    }
  });
  (edition.axis_candidates ?? []).forEach((candidate, index) => {
    for (const itemId of candidate.item_ids ?? []) {
      if (!itemIds.has(itemId)) errors.push(error('unresolved_axis_item', `${path}/axis_candidates/${index}/item_ids`, `unknown item ${itemId}`));
      covered.add(itemId);
    }
  });
  edition.items.forEach((item, index) => {
    if (!covered.has(item.id)) errors.push(error('item_without_axis', `${path}/items/${index}`, `item ${item.id} must belong to an axis or an axis candidate`));
  });
}

export function validateEditionSnapshot(edition, path = '/edition') {
  const errors = [...validateDocument('edition', edition, path).errors];
  if (errors.length === 0) checkEdition(edition, path, errors);
  return result(errors);
}


// ---- aoi.news.article.v1 (FSA news-renewal design §6.2, §16) ----------------------------------
export const ARTICLE_V1 = 'aoi.news.article.v1';
export const PRIMARY_SOURCE_KINDS = Object.freeze(['official', 'documentation', 'release', 'repository', 'paper', 'advisory', 'regulator']);
export const ARTICLE_MIN_SITES = 3;
const SECOND_LEVEL = new Set(['co', 'ac', 'or', 'ne', 'go', 'com', 'org', 'gov', 'edu', 'net', 'lg', 'ed']);
// Registrable site, approximately (no public-suffix list): blog.example.com -> example.com, a.example.co.jp -> example.co.jp.
export function siteOf(hostname) {
  const labels = String(hostname).toLowerCase().replace(/\.$/, '').split('.').filter(Boolean);
  if (labels[0] === 'www') labels.shift();
  if (labels.length >= 3 && labels.at(-1).length === 2 && SECOND_LEVEL.has(labels.at(-2))) return labels.slice(-3).join('.');
  return labels.slice(-2).join('.');
}
const CLAIM_MARKER = /\[(c\d{1,2})\]/g;
export function articleParagraphs(body) {
  const out = [];
  for (const block of String(body).split(/\n\s*\n/)) {
    const lines = /^\s*[-*] /.test(block) ? block.split('\n') : [block];
    for (const line of lines) {
      const text = line.trim();
      if (text && !text.startsWith('#')) out.push(text);
    }
  }
  return out;
}
const jstDate = (value) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Tokyo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(value));

function checkArticle(article, path, errors) {
  if (!validDate(article.article_id.slice(0, 10)) || jstDate(article.published_at) !== article.article_id.slice(0, 10)) {
    errors.push(error('article_date_coherence', `${path}/article_id`, 'article_id must start with the JST date of published_at'));
  }
  if (Date.parse(article.updated_at) < Date.parse(article.published_at)) {
    errors.push(error('article_time_order', `${path}/updated_at`, 'updated_at must not be earlier than published_at'));
  }
  if (!knownAxisIds.has(article.lens_id)) errors.push(error('unknown_axis', `${path}/lens_id`, `lens ${article.lens_id} is not defined in src/content/news/axes.json`));

  const kind = article.change.kind;
  const corrected = kind === 'corrected' || article.corrected_at || article.correction_note;
  if (corrected && (kind !== 'corrected' || !article.corrected_at || !article.correction_note)) {
    errors.push(error('correction_semantics', path, 'corrections require corrected_at, correction_note, and corrected change state'));
  }
  if (article.corrected_at && Date.parse(article.corrected_at) <= Date.parse(article.published_at)) {
    errors.push(error('correction_time_order', `${path}/corrected_at`, 'corrected_at must be later than published_at'));
  }
  if (kind === 'withdrawn' && !article.change.note) errors.push(error('withdrawn_semantics', `${path}/change`, 'withdrawal requires a reason in change.note'));

  const sourceIds = new Set();
  const sites = new Set();
  let primaries = 0;
  article.sources.forEach((source, index) => {
    const sourcePath = `${path}/sources/${index}`;
    if (sourceIds.has(source.id)) errors.push(error('duplicate_source_id', `${sourcePath}/id`, `duplicate source ${source.id}`));
    sourceIds.add(source.id);
    checkPublicUrl(source.url, `${sourcePath}/url`, errors);
    try {
      if (normalizeSourceUrl(source.url) !== source.url) errors.push(error('url_not_normalized', `${sourcePath}/url`, 'known tracking parameters or fragments must be removed before validation'));
      const host = new URL(source.url).hostname.toLowerCase();
      if (host !== source.domain) errors.push(error('source_domain_mismatch', `${sourcePath}/domain`, 'domain must be derived from url'));
      sites.add(siteOf(host));
    } catch { /* Schema error already reports malformed input. */ }
    if (source.primary && !PRIMARY_SOURCE_KINDS.includes(source.source_kind)) {
      errors.push(error('primary_kind', `${sourcePath}/primary`, `a ${source.source_kind} source cannot be primary`));
    } else if (source.primary) primaries += 1;
  });
  if (sites.size < ARTICLE_MIN_SITES) errors.push(error('article_independent_sources', `${path}/sources`, `at least ${ARTICLE_MIN_SITES} sources from different sites are required`));
  if (primaries < 1) errors.push(error('article_primary_source', `${path}/sources`, 'at least one primary source is required'));

  const claimIds = new Set();
  const cited = new Set();
  article.claims.forEach((claim, index) => {
    const claimPath = `${path}/claims/${index}`;
    if (claimIds.has(claim.id)) errors.push(error('duplicate_claim_id', `${claimPath}/id`, `duplicate claim ${claim.id}`));
    claimIds.add(claim.id);
    for (const sourceId of claim.source_ids) {
      if (!sourceIds.has(sourceId)) errors.push(error('unresolved_source', `${claimPath}/source_ids`, `unknown source ${sourceId}`));
      cited.add(sourceId);
    }
    claim.anchors.forEach((anchor, anchorIndex) => {
      if (!claim.source_ids.includes(anchor.source_id)) {
        errors.push(error('anchor_source', `${claimPath}/anchors/${anchorIndex}/source_id`, 'an anchor must point into one of the claim sources'));
      }
    });
  });
  article.sources.forEach((source, index) => {
    if (!cited.has(source.id)) errors.push(error('uncited_source', `${path}/sources/${index}`, `source ${source.id} is not cited by any claim`));
  });

  if (/https?:\/\/|\]\(/i.test(article.body)) errors.push(error('body_link', `${path}/body`, 'body must not contain links or URLs; sources are listed in sources'));
  const used = new Set();
  articleParagraphs(article.body).forEach((paragraph, index) => {
    const ids = [...paragraph.matchAll(CLAIM_MARKER)].map((match) => match[1]);
    if (!ids.length) errors.push(error('uncited_paragraph', `${path}/body`, `paragraph ${index} cites no claim`));
    for (const id of ids) {
      if (!claimIds.has(id)) errors.push(error('unresolved_claim', `${path}/body`, `unknown claim ${id}`));
      used.add(id);
    }
  });
  article.claims.forEach((claim, index) => {
    if (!used.has(claim.id)) errors.push(error('claim_not_in_body', `${path}/claims/${index}`, `claim ${claim.id} is not cited in body`));
  });
}

export function validateArticle(article, path = '/article') {
  const errors = [...validateDocument('article', article, path).errors];
  if (errors.length === 0) checkArticle(article, path, errors);
  return result(errors);
}

const isoTime = (value) => Date.parse(value);
function validateContextDocument(context, path, errors) {
  const latest = context.revisions.at(-1);
  if (!latest) return;
  if (context.current_view !== latest.resulting_view) errors.push(error('current_view_mismatch', `${path}/current_view`, 'current_view must equal the latest resulting_view'));
  if (context.updated_at !== latest.changed_at) errors.push(error('updated_at_mismatch', `${path}/updated_at`, 'updated_at must equal the latest changed_at'));
  const revisionIds = new Set();
  context.revisions.forEach((revision, index) => {
    if (revisionIds.has(revision.id)) errors.push(error('duplicate_revision_id', `${path}/revisions/${index}/id`, 'revision IDs must be unique'));
    revisionIds.add(revision.id);
    if (index > 0 && isoTime(revision.changed_at) <= isoTime(context.revisions[index - 1].changed_at)) {
      errors.push(error('revision_order', `${path}/revisions/${index}/changed_at`, 'revisions must be strictly ordered by changed_at'));
    }
  });
}

const sameSet = (left, right) => canonical([...left].sort()) === canonical([...right].sort());
export function validateContextTransition(previous, candidate, path = '/contexts/0') {
  const errors = [];
  const candidateSchema = validateDocument('context', candidate, path);
  errors.push(...candidateSchema.errors);
  if (candidateSchema.ok) validateContextDocument(candidate, path, errors);
  if (!previous) return result(errors);

  const previousSchema = validateDocument('context', previous, '/previous_contexts/0');
  errors.push(...previousSchema.errors);
  if (!previousSchema.ok || !candidateSchema.ok) return result(errors);
  validateContextDocument(previous, '/previous_contexts/0', errors);
  if (previous.id !== candidate.id || previous.slug !== candidate.slug) errors.push(error('context_identity', path, 'Context id and slug are immutable'));

  const prefix = candidate.revisions.slice(0, previous.revisions.length);
  if (candidate.revisions.length < previous.revisions.length || canonical(prefix) !== canonical(previous.revisions)) {
    errors.push(error('revision_prefix', `${path}/revisions`, 'the previous revision array must be an immutable prefix'));
  }

  const meaningChanged = previous.current_view !== candidate.current_view
    || previous.updated_at !== candidate.updated_at
    || !sameSet(previous.supporting_signal_ids, candidate.supporting_signal_ids)
    || canonical(previous.operator_context ?? null) !== canonical(candidate.operator_context ?? null);
  const appended = candidate.revisions.length - previous.revisions.length;
  if (meaningChanged && appended !== 1) errors.push(error('revision_required', `${path}/revisions`, 'an editorial state change requires exactly one appended revision'));
  if (!meaningChanged && appended !== 0) errors.push(error('revision_without_change', `${path}/revisions`, 'an idempotent or metadata-only publication must not fabricate a revision'));
  return result(errors);
}

function result(errors) {
  const sorted = errors.sort((a, b) => a.path.localeCompare(b.path) || a.code.localeCompare(b.code) || a.message.localeCompare(b.message));
  return { ok: sorted.length === 0, errors: sorted };
}

export function validatePublicCatalog(editions, contexts) {
  const errors = [];
  if (!Array.isArray(editions)) errors.push(error('catalog_shape', '/editions', 'must be an array'));
  if (!Array.isArray(contexts)) errors.push(error('catalog_shape', '/contexts', 'must be an array'));
  if (!Array.isArray(editions) || !Array.isArray(contexts)) return result(errors);

  const validEditions = [];
  editions.forEach((edition, index) => {
    const path = `/editions/${index}`;
    if (isObject(edition) && !['selection-window', 'selection-snapshot'].includes(edition.coverage_kind)) {
      errors.push(error('coverage_kind', `${path}/coverage_kind`, 'coverage_kind must identify a supported selection evidence branch'));
    }
    const schemaResult = validateDocument('edition', edition, path);
    errors.push(...schemaResult.errors);
    if (schemaResult.ok) {
      checkEdition(edition, path, errors);
      validEditions.push({ edition, path });
    }
  });
  const validContexts = [];
  contexts.forEach((context, index) => {
    const path = `/contexts/${index}`;
    const schemaResult = validateDocument('context', context, path);
    errors.push(...schemaResult.errors);
    if (schemaResult.ok) {
      validateContextDocument(context, path, errors);
      validContexts.push({ context, path });
    }
  });

  const editionIds = new Set();
  const editionRoutes = new Set();
  validEditions.forEach(({ edition, path }) => {
    const route = `/news/${edition.edition_id}/`;
    if (editionIds.has(edition.edition_id)) errors.push(error('duplicate_edition_id', `${path}/edition_id`, `Edition ID ${edition.edition_id} is globally reused`));
    if (editionRoutes.has(route)) errors.push(error('duplicate_edition_route', `${path}/edition_id`, `Edition route ${route} is globally reused`));
    editionIds.add(edition.edition_id);
    editionRoutes.add(route);
  });
  const signalMap = new Map();
  validEditions.forEach(({ edition, path }) => edition.items.forEach((signal, index) => {
    const signalPath = `${path}/items/${index}`;
    if (signalMap.has(signal.id)) errors.push(error('duplicate_signal_id', `${signalPath}/id`, `Signal ID ${signal.id} is globally reused`));
    else signalMap.set(signal.id, { signal, path: signalPath });
  }));
  const contextMap = new Map();
  validContexts.forEach(({ context, path }) => {
    if (contextMap.has(context.id)) errors.push(error('duplicate_context_id', `${path}/id`, `Context ID ${context.id} is globally reused`));
    else contextMap.set(context.id, { context, path });
  });

  for (const { signal, path } of signalMap.values()) {
    signal.context_ids.forEach((contextId, index) => {
      if (!contextMap.has(contextId)) errors.push(error('unresolved_context_reference', `${path}/context_ids/${index}`, `unknown Context ${contextId}`));
    });
  }
  const withdrawnEditionSignals = new Set(validEditions
    .filter(({ edition }) => edition.publication_status === 'withdrawn')
    .flatMap(({ edition }) => edition.items.map((signal) => signal.id)));
  for (const { context, path } of contextMap.values()) {
    const currentIds = new Set(context.supporting_signal_ids);
    context.supporting_signal_ids.forEach((signalId, index) => {
      const signal = signalMap.get(signalId)?.signal;
      if (!signal) errors.push(error('unresolved_signal_reference', `${path}/supporting_signal_ids/${index}`, `unknown Signal ${signalId}`));
      else if (signal.verification.status === 'withdrawn') errors.push(error('withdrawn_current_support', `${path}/supporting_signal_ids/${index}`, 'withdrawn Signal cannot be current support'));
      else if (withdrawnEditionSignals.has(signalId)) errors.push(error('withdrawn_current_support', `${path}/supporting_signal_ids/${index}`, 'a Signal of a withdrawn Edition cannot be current support'));
    });
    const historicalIds = new Set();
    context.revisions.forEach((revision, revisionIndex) => revision.evidence_signal_ids.forEach((signalId, evidenceIndex) => {
      historicalIds.add(signalId);
      if (!signalMap.has(signalId)) errors.push(error('unresolved_signal_reference', `${path}/revisions/${revisionIndex}/evidence_signal_ids/${evidenceIndex}`, `unknown Signal ${signalId}`));
    }));
    const expected = new Set([...currentIds, ...historicalIds]);
    for (const [signalId, entry] of signalMap) {
      if (entry.signal.context_ids.includes(context.id) !== expected.has(signalId)) {
        errors.push(error('reference_closure', path, `Signal ${signalId} and Context ${context.id} must reference each other exactly`));
      }
    }
  }
  return result(errors);
}

export function validatePublicationBundle(bundle) {
  const errors = [];
  const allowedBundleKeys = new Set(['edition', 'contexts', 'context_transitions', 'previous_contexts', 'receipts', 'published_editions', 'published_contexts']);
  if (!isObject(bundle)) return result([error('bundle_shape', '', 'bundle must be an object')]);
  for (const key of Object.keys(bundle)) if (!allowedBundleKeys.has(key)) errors.push(error('bundle_shape', `/${key}`, 'unknown bundle field'));
  for (const key of allowedBundleKeys) if (!Object.hasOwn(bundle, key)) errors.push(error('bundle_shape', `/${key}`, 'required bundle field'));
  const edition = bundle.edition;
  const contexts = Array.isArray(bundle.contexts) ? bundle.contexts : [];
  const contextTransitions = Array.isArray(bundle.context_transitions) ? bundle.context_transitions : [];
  const previousContexts = Array.isArray(bundle.previous_contexts) ? bundle.previous_contexts : [];
  const receipts = Array.isArray(bundle.receipts) ? bundle.receipts : [];
  const publishedEditions = Array.isArray(bundle.published_editions) ? bundle.published_editions : [];
  const publishedContexts = Array.isArray(bundle.published_contexts) ? bundle.published_contexts : [];
  if (!isObject(edition)) errors.push(error('bundle_shape', '/edition', 'must be an object'));
  if (isObject(edition) && !['selection-window', 'selection-snapshot'].includes(edition.coverage_kind)) {
    errors.push(error('coverage_kind', '/edition/coverage_kind', 'coverage_kind must identify a supported selection evidence branch'));
  }
  for (const key of ['contexts', 'context_transitions', 'previous_contexts', 'receipts', 'published_editions', 'published_contexts']) {
    if (!Array.isArray(bundle[key])) errors.push(error('bundle_shape', `/${key}`, 'must be an array'));
  }
  if (!isObject(edition) || [...allowedBundleKeys].slice(1).some((key) => !Array.isArray(bundle[key]))) return result(errors);

  contextTransitions.forEach((transition, index) => {
    const path = `/context_transitions/${index}`;
    if (!isObject(transition)) {
      errors.push(error('bundle_shape', path, 'transition must be an object'));
      return;
    }
    for (const key of ['context_id', 'kind']) if (!Object.hasOwn(transition, key)) errors.push(error('bundle_shape', `${path}/${key}`, 'required transition field'));
    for (const key of Object.keys(transition)) if (!['context_id', 'kind'].includes(key)) errors.push(error('bundle_shape', `${path}/${key}`, 'unknown transition field'));
    if (typeof transition.context_id !== 'string' || !/^[a-z0-9][a-z0-9-]{2,79}$/.test(transition.context_id)) errors.push(error('bundle_shape', `${path}/context_id`, 'must be a valid Context ID'));
    if (!['initial', 'update'].includes(transition.kind)) errors.push(error('bundle_shape', `${path}/kind`, 'must be initial or update'));
  });

  const allEditions = [...publishedEditions, edition];
  const candidateContextIds = new Set(contexts.filter(isObject).map((context) => context.id));
  const contextDocuments = [
    ...publishedContexts.map((context, index) => ({ context, path: `/published_contexts/${index}` })),
    ...contexts.map((context, index) => ({ context, path: `/contexts/${index}` })),
  ];
  const allContextEntries = [
    ...publishedContexts
      .map((context, index) => ({ context, path: `/published_contexts/${index}` }))
      .filter(({ context }) => !isObject(context) || !candidateContextIds.has(context.id)),
    ...contexts.map((context, index) => ({ context, path: `/contexts/${index}` })),
  ];
  allEditions.forEach((entry, index) => {
    const path = index === allEditions.length - 1 ? '/edition' : `/published_editions/${index}`;
    const schemaResult = validateDocument('edition', entry, path);
    errors.push(...schemaResult.errors);
    if (schemaResult.ok) checkEdition(entry, path, errors);
  });
  contextDocuments.forEach(({ context, path }) => {
    const schemaResult = validateDocument('context', context, path);
    errors.push(...schemaResult.errors);
    if (schemaResult.ok) validateContextDocument(context, path, errors);
  });
  receipts.forEach((receipt, index) => errors.push(...validateDocument('receipt', receipt, `/receipts/${index}`).errors));

  const editionIds = new Set();
  const editionRoutes = new Set();
  const signalMap = new Map();
  allEditions.forEach((entry, editionIndex) => {
    if (!isObject(entry) || !Array.isArray(entry.items)) return;
    const editionPath = editionIndex === allEditions.length - 1 ? '/edition' : `/published_editions/${editionIndex}`;
    const route = `/news/${entry.edition_id}/`;
    if (editionIds.has(entry.edition_id)) errors.push(error('duplicate_edition_id', `${editionPath}/edition_id`, `Edition ID ${entry.edition_id} is globally reused`));
    if (editionRoutes.has(route)) errors.push(error('duplicate_edition_route', `${editionPath}/edition_id`, `Edition route ${route} is globally reused`));
    editionIds.add(entry.edition_id);
    editionRoutes.add(route);
    entry.items.forEach((signal, signalIndex) => {
      const path = editionIndex === allEditions.length - 1 ? `/edition/items/${signalIndex}` : `/published_editions/${editionIndex}/items/${signalIndex}`;
      if (signalMap.has(signal.id)) errors.push(error('duplicate_signal_id', `${path}/id`, `Signal ID ${signal.id} is globally reused`));
      else signalMap.set(signal.id, { signal, path });
    });
  });
  const contextMap = new Map();
  allContextEntries.forEach(({ context, path }) => {
    if (!isObject(context)) return;
    if (contextMap.has(context.id)) errors.push(error('duplicate_context_id', `${path}/id`, `Context ID ${context.id} is globally reused`));
    else contextMap.set(context.id, { context, path });
  });

  for (const { signal, path } of signalMap.values()) {
    for (const [index, contextId] of (signal.context_ids ?? []).entries()) {
      if (!contextMap.has(contextId)) errors.push(error('unresolved_context_reference', `${path}/context_ids/${index}`, `unknown Context ${contextId}`));
    }
    const previousIds = signal.change?.previous_signal_ids ?? [];
    if (!unique(previousIds)) errors.push(error('duplicate_reference', `${path}/change/previous_signal_ids`, 'previous_signal_ids must be unique'));
    for (const [index, previousId] of previousIds.entries()) {
      const previous = signalMap.get(previousId)?.signal;
      if (!previous) errors.push(error('unresolved_signal_reference', `${path}/change/previous_signal_ids/${index}`, `unknown Signal ${previousId}`));
      else if (previousId === signal.id) errors.push(error('self_reference', `${path}/change/previous_signal_ids/${index}`, 'Signal cannot reference itself'));
      else if (isoTime(previous.observed_at) >= isoTime(signal.observed_at)) errors.push(error('stale_previous_signal', `${path}/change/previous_signal_ids/${index}`, 'previous Signal must have an earlier observed_at'));
    }
  }

  for (const { context, path } of contextMap.values()) {
    const currentIds = new Set(context.supporting_signal_ids ?? []);
    for (const [index, signalId] of (context.supporting_signal_ids ?? []).entries()) {
      const signal = signalMap.get(signalId)?.signal;
      if (!signal) errors.push(error('unresolved_signal_reference', `${path}/supporting_signal_ids/${index}`, `unknown Signal ${signalId}`));
      else if (signal.verification?.status === 'withdrawn') errors.push(error('withdrawn_current_support', `${path}/supporting_signal_ids/${index}`, 'withdrawn Signal cannot be current support'));
    }
    const historicalIds = new Set();
    (context.revisions ?? []).forEach((revision, revisionIndex) => revision.evidence_signal_ids?.forEach((signalId, evidenceIndex) => {
      historicalIds.add(signalId);
      if (!signalMap.has(signalId)) errors.push(error('unresolved_signal_reference', `${path}/revisions/${revisionIndex}/evidence_signal_ids/${evidenceIndex}`, `unknown Signal ${signalId}`));
    }));
    const expected = new Set([...currentIds, ...historicalIds]);
    for (const [signalId, entry] of signalMap) {
      const signalHasContext = entry.signal.context_ids?.includes(context.id) ?? false;
      if (signalHasContext !== expected.has(signalId)) errors.push(error('reference_closure', path, `Signal ${signalId} and Context ${context.id} must reference each other exactly`));
    }
  }

  const receiptMap = new Map();
  receipts.forEach((receipt, index) => {
    if (!isObject(receipt)) return;
    if (!receiptMap.has(receipt.signal_id)) receiptMap.set(receipt.signal_id, []);
    receiptMap.get(receipt.signal_id).push({ receipt, path: `/receipts/${index}` });
  });
  for (const [signalId, { signal, path }] of signalMap) {
    const approved = (receiptMap.get(signalId) ?? []).filter(({ receipt }) => receipt.decision === 'approved'
      && receipt.normalized_source_url === signal.source_url
      && receipt.source_kind === signal.source_kind
      && receipt.claim_locator.trim().length >= 8);
    if (approved.length !== 1) errors.push(error('missing_approved_receipt', path, `Signal ${signalId} requires exactly one matching approved source-read receipt`));
  }
  for (const [signalId, entries] of receiptMap) {
    if (!signalMap.has(signalId)) entries.forEach(({ path }) => errors.push(error('orphan_receipt', path, `receipt references unknown Signal ${signalId}`)));
  }

  contexts.forEach((context, index) => {
    if (!isObject(context)) return;
    const transitions = contextTransitions.filter((entry) => isObject(entry) && entry.context_id === context.id);
    const previousMatches = previousContexts.filter((entry) => isObject(entry) && entry.id === context.id);
    const publishedMatches = publishedContexts.filter((entry) => isObject(entry) && entry.id === context.id);
    if (transitions.length !== 1) {
      errors.push(error('context_transition_declaration', `/contexts/${index}`, 'each candidate Context requires exactly one transition declaration'));
      return;
    }
    if (transitions[0].kind === 'update') {
      if (previousMatches.length !== 1) {
        errors.push(error('missing_previous_context', `/contexts/${index}`, 'an update requires exactly one immediately preceding canonical Context'));
        return;
      }
      if (publishedMatches.length !== 1 || canonical(publishedMatches[0]) !== canonical(previousMatches[0])) {
        errors.push(error('previous_context_not_canonical', `/contexts/${index}`, 'the previous Context must exactly match the complete published Context index'));
        return;
      }
      errors.push(...validateContextTransition(previousMatches[0], context, `/contexts/${index}`).errors);
      return;
    }
    if (previousMatches.length !== 0) errors.push(error('unexpected_previous_context', `/contexts/${index}`, 'an initial Context must not declare previous state'));
    if (publishedMatches.length !== 0) errors.push(error('duplicate_context_id', `/contexts/${index}/id`, `Context ID ${context.id} already exists in the complete published Context index`));
    if (context.revisions?.length !== 1) errors.push(error('initial_context_history', `/contexts/${index}/revisions`, 'an initial Context must begin with exactly one revision'));
    errors.push(...validateContextTransition(undefined, context, `/contexts/${index}`).errors);
  });
  contextTransitions.forEach((transition, index) => {
    if (isObject(transition) && !contexts.some((context) => isObject(context) && context.id === transition.context_id)) {
      errors.push(error('orphan_context_transition', `/context_transitions/${index}`, 'transition declaration has no candidate Context'));
    }
  });
  previousContexts.forEach((previous, index) => {
    if (!isObject(previous)) {
      errors.push(...validateDocument('context', previous, `/previous_contexts/${index}`).errors);
      return;
    }
    if (!contexts.some((context) => isObject(context) && context.id === previous.id)) errors.push(error('orphan_previous_context', `/previous_contexts/${index}`, 'previous Context has no candidate'));
  });
  return result(errors);
}
