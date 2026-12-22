import type { FilterQuery, Model, Types } from 'mongoose';
import type { ZodTypeAny } from 'zod';
import { ZodEffects, ZodError } from 'zod';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '../core/errors.js';
import { zodIssueDetails } from '../helpers/zod-issues.helper.js';
import { toPlainJson } from '../helpers/plain.helper.js';
import { resolveLayout } from '../helpers/page-layout.helper.js';
import { invalidateEntity } from './cache.service.js';
import { assertMediaKinds } from './media.service.js';
import { record } from './audit.service.js';
import { changedFields, fieldChanges } from '../helpers/audit-diff.helper.js';
import { deleteDraft, findDraft, saveDraft, scheduleDraft, toDraftState } from './draft.service.js';
import { recordVersion } from './version.service.js';
import { LegalPage, Page, Settings } from '../models/index.js';
import { schemaForPage } from '../validators/pages/index.js';
import { settingsWriteSchema } from '../validators/settings.validator.js';
import { legalPageWriteSchema } from '../validators/legal-page.validator.js';
import type { CacheEntity } from '../constants/cache-tags.js';
import type { PageKey } from '../types/api.js';

/**
 * The ten page documents, site settings and the two legal pages share one
 * implementation.
 *
 * Every one is a single document with a `revision`, replaced whole by PUT and
 * merged section by section by PATCH. The part worth getting right — validate
 * the *result* of the merge, then save only if nobody else saved first — is
 * identical for every one of them, so it exists once here and the differences
 * live in a config (ADR-015).
 *
 * A write to something live is saved as a draft and reaches the site only when
 * it is published, now or at a set time (ADR-075). The admin read shows the
 * draft, with `draftState` saying so; the public composers read the live
 * document and never see a draft.
 */

export type SingletonDoc = Record<string, unknown> & { revision: number };

export interface ActorContext {
  readonly actorId?: Types.ObjectId;
  /** Holds `users_roles_settings`, so may change T1's site settings (ADR-160). */
  readonly mayChangeSiteSettings?: boolean;
}

/**
 * T1 "Site settings" fields on the settings document: the IT manager's only
 * (ADR-160). The rest of the document is the shared blocks, which Business
 * development edits and publishes.
 */
export const SITE_SETTINGS_FIELDS: readonly string[] = [
  'firmName',
  'logo',
  'favicon',
  'shareImage',
  'seoDefaults',
];

export interface SingletonConfig {
  /** The document this singleton lives in. */
  readonly model: Model<unknown>;
  /** Selects the one document; `{ key: 'home' }` or `{ key: 'site' }`. */
  readonly filter: FilterQuery<unknown>;
  /** What the *whole* document must satisfy after a write. */
  readonly schema: ZodTypeAny;
  readonly entity: CacheEntity;
  /** Cache key for `tagsFor`, when the entity has per-item tags. */
  readonly cacheKey?: string;
  /** Used in the 404 message. */
  readonly label: string;
  /** Where its draft is kept (ADR-075). */
  readonly draft: { readonly entity: string; readonly key: string };
  /**
   * Whether a write is staged as a draft rather than applied. Pages and
   * settings are always live; a legal page only once published, and a change
   * of its status (publishing or withdrawing it) applies at once.
   */
  readonly stages: (live: SingletonDoc, next: Record<string, unknown>) => boolean;
  /**
   * Whether a write applied straight to the live document put it on the site,
   * which is a publish for the version history (ADR-076): a legal page whose
   * status is set to published.
   */
  readonly publishesOnWrite?: (next: Record<string, unknown>) => boolean;
  /**
   * Server-owned fields a publish sets: a legal page's "Last updated" date
   * (ADR-089).
   */
  readonly publishSets?: () => Record<string, unknown>;
}

const always = (): boolean => true;

export const pageConfig = (key: PageKey): SingletonConfig => ({
  model: Page as unknown as Model<unknown>,
  filter: { key },
  schema: schemaForPage(key),
  entity: 'page',
  cacheKey: key,
  label: `Page "${key}"`,
  draft: { entity: 'page', key },
  stages: always,
});

/**
 * A legal page (ADR-057). The key is any slug; one that names no document is a
 * 404 from `getSingleton`, like a page key with no document.
 */
export const legalPageConfig = (key: string): SingletonConfig => ({
  model: LegalPage as unknown as Model<unknown>,
  filter: { key },
  schema: legalPageWriteSchema,
  entity: 'legalPage',
  cacheKey: key,
  label: 'Legal page',
  draft: { entity: 'legalPage', key },
  stages: (live, next) => live.status === 'published' && next.status === 'published',
  publishesOnWrite: (next) => next.status === 'published',
  publishSets: () => ({ publishedAt: new Date() }),
});

export const settingsConfig = (): SingletonConfig => ({
  model: Settings as unknown as Model<unknown>,
  filter: { key: 'site' },
  schema: settingsWriteSchema,
  entity: 'settings',
  label: 'Site settings',
  draft: { entity: 'settings', key: 'site' },
  stages: always,
});

/** Fields the server owns, kept on a read and never accepted on a write. */
export const SINGLETON_META: ReadonlySet<string> = new Set([
  '_id',
  'key',
  'revision',
  'createdAt',
  'updatedAt',
  'draftState',
  'publishedAt',
  // A legal page's old approval request (ADR-153): left on stored pages, never written.
  'approval',
  // The settings' previews (ADR-143): read-only, ignored if sent back.
  '_expanded',
]);
const META = SINGLETON_META;

/**
 * The sections this singleton actually has, taken from its Zod schema.
 *
 * Every page document declares *every* page's sections, defaulting the ones it
 * does not use to null, so a raw read of the Home page also carries `story`,
 * `stats` and the rest as nulls. Handing those back would make the admin GET
 * body invalid as a PUT body — the schema is `strict()` — which is exactly the
 * round-trip guarantee in docs/API.md. The schema is already the list of what
 * belongs to a key, so it is the list used here.
 */
function sectionNames(schema: ZodTypeAny): string[] {
  // A refined or transformed schema (a legal page's) is an object underneath.
  let inner: ZodTypeAny = schema;
  while (inner instanceof ZodEffects) inner = inner.innerType() as ZodTypeAny;
  const shape = (inner as { shape?: Record<string, unknown> }).shape;
  return shape === undefined ? [] : Object.keys(shape);
}

/**
 * Meta plus this key's sections, and nothing else, as plain JSON values.
 *
 * The conversion matters as much as the filtering: a merged section still
 * holding `lean()`'s ObjectIds would fail its own schema, which expects the id
 * strings the dashboard sends.
 */
function narrow(config: SingletonConfig, doc: SingletonDoc): SingletonDoc {
  const sections = new Set(sectionNames(config.schema));

  const kept = Object.fromEntries(
    Object.entries(doc).filter(([field]) => META.has(field) || sections.has(field))
  );

  return toPlainJson(kept) as SingletonDoc;
}

async function getLive(config: SingletonConfig): Promise<SingletonDoc> {
  const doc = await config.model.findOne(config.filter).lean<SingletonDoc | null>();
  if (!doc) throw new NotFoundError(config.label);
  return doc;
}

/**
 * The admin view: the draft when there is one, else the live document, with
 * `draftState` saying which, and the revision an edit must send back.
 */
export async function getSingleton(config: SingletonConfig): Promise<SingletonDoc> {
  const live = await getLive(config);
  const draft = await findDraft(config.draft.entity, config.draft.key);

  const view: SingletonDoc = draft
    ? { ...live, ...draft.data, revision: draft.revision, draftState: toDraftState(draft) }
    : { ...live, draftState: toDraftState(null) };

  // A layout saved before a section was added to its page lacks it; read it
  // complete, so saving another section does not fail on the old list.
  if (config.entity === 'page' && Array.isArray(view.layout)) {
    view.layout = resolveLayout(config.draft.key as PageKey, view.layout);
  }

  return narrow(config, view);
}

/** The editable half of a stored document: what a PUT body is compared against. */
function editablePart(doc: SingletonDoc): Record<string, unknown> {
  return Object.fromEntries(Object.entries(doc).filter(([field]) => !META.has(field)));
}

/**
 * Validate the whole document, turning a Zod failure into a 400 whose paths
 * point at the offending section.
 */
function validated(config: SingletonConfig, candidate: unknown): Record<string, unknown> {
  try {
    return config.schema.parse(candidate) as Record<string, unknown>;
  } catch (error) {
    if (error instanceof ZodError) {
      throw new ValidationError('The document is not valid for this key', zodIssueDetails(error));
    }
    throw error;
  }
}

const staleError = (current: number): ConflictError =>
  new ConflictError('This record changed since you loaded it. Reload and reapply your changes.', [
    { path: 'revision', message: `current revision is ${String(current)}` },
  ]);

/**
 * Apply `next` to the live document, but only over the revision the editor
 * actually read. The check is part of the same `findOneAndUpdate` as the
 * change, so two concurrent saves cannot both believe they won.
 */
async function saveLive(
  config: SingletonConfig,
  expectedRevision: number,
  next: Record<string, unknown>
): Promise<void> {
  const updated = await config.model
    .findOneAndUpdate(
      { ...config.filter, revision: expectedRevision } as FilterQuery<unknown>,
      // No `updatedBy`: neither singleton carries one, and the models are
      // `strict: 'throw'`, so inventing the field here would fail every save.
      { $set: next, $inc: { revision: 1 } },
      { new: true, runValidators: true }
    )
    .lean<SingletonDoc | null>();

  if (updated) {
    invalidateEntity(config.entity, config.cacheKey);
    return;
  }

  // Nothing matched: either it is gone, or somebody else saved first.
  const current = await getLive(config);
  throw staleError(current.revision);
}

/**
 * Save a validated whole document: as a draft when the thing is live, or
 * straight to the live document when it is not (ADR-075).
 */
async function write(
  config: SingletonConfig,
  expectedRevision: number,
  next: Record<string, unknown>,
  context: ActorContext
): Promise<SingletonDoc> {
  // A PDF in a hero, or a picture as the firm profile, is refused (ADR-053).
  await assertMediaKinds(config.model.modelName, next);

  const live = await getLive(config);
  const before = editablePart(await getSingleton(config));
  assertMayChangeSiteSettings(config, context, before, next);

  if (config.stages(live, next)) {
    await saveDraft({
      entity: config.draft.entity,
      key: config.draft.key,
      data: next,
      expectedRevision,
      liveRevision: live.revision,
      actorId: context.actorId ?? null,
    });
    await recordEdit(config, context, 'save', before, next);
    return getSingleton(config);
  }

  // Applied directly: any draft is superseded, after its revision is checked.
  const draft = await findDraft(config.draft.entity, config.draft.key);
  if (draft && draft.revision !== expectedRevision) throw staleError(draft.revision);
  const publishes = config.publishesOnWrite?.(next) === true;
  await saveLive(
    config,
    draft ? live.revision : expectedRevision,
    publishes ? stamped(config, next) : next
  );
  if (draft) await deleteDraft(config.draft.entity, config.draft.key);
  const version = publishes ? await recordPublished(config, context, null) : null;
  await recordEdit(config, context, publishes ? 'publish' : 'save', before, next, version);

  return getSingleton(config);
}

/** A save that touches T1's site settings needs `users_roles_settings` (ADR-160). */
function assertMayChangeSiteSettings(
  config: SingletonConfig,
  context: ActorContext,
  before: Record<string, unknown>,
  next: Record<string, unknown>
): void {
  if (config.entity !== 'settings' || context.mayChangeSiteSettings === true) return;
  // A field left out of a PUT keeps what is stored, so only fields sent count.
  const sent = SITE_SETTINGS_FIELDS.filter((field) => field in next);
  const touched = changedFields(before, next, sent);
  if (touched.length > 0) {
    throw new ForbiddenError(
      'Only the IT manager can change site settings',
      touched.map((field) => ({ path: field, message: 'requires users_roles_settings' }))
    );
  }
}

/** `next` plus what this singleton's publish sets (ADR-089). */
const stamped = (
  config: SingletonConfig,
  next: Record<string, unknown>
): Record<string, unknown> => ({ ...next, ...config.publishSets?.() });

/**
 * The audit entry for a save or a publish (ADR-149): site settings with the
 * old and new value of each changed section, pages and legal pages with the
 * names of the changed sections and, on a publish, the version it made. A
 * save that changed nothing is not recorded.
 */
async function recordEdit(
  config: SingletonConfig,
  context: ActorContext,
  action: 'save' | 'publish',
  before: Record<string, unknown>,
  after: Record<string, unknown>,
  version: number | null = null
): Promise<void> {
  const fields = sectionNames(config.schema);
  const changes = config.entity === 'settings' ? fieldChanges(before, after, fields) : null;
  const changed = changes === null ? changedFields(before, after, fields) : null;
  if (action === 'save' && (changes ?? changed ?? []).length === 0) return;

  await record({
    actor: context.actorId ?? null,
    action: `${config.entity}.${action}`,
    entity: config.model.modelName,
    meta: auditKey(config),
    changes,
    changedFields: changed,
    version,
  });
}

/** Snapshot the live document into the version history (ADR-076). */
async function recordPublished(
  config: SingletonConfig,
  context: ActorContext,
  note: string | null
): Promise<number | null> {
  const { draftState: _draftState, ...data } = await getSingleton(config);
  return recordVersion({
    entity: config.draft.entity,
    key: config.draft.key,
    data,
    actorId: context.actorId ?? null,
    note,
  });
}

/** PUT: the body is the whole document. */
export async function replaceSingleton(
  config: SingletonConfig,
  expectedRevision: number,
  input: Record<string, unknown>,
  context: ActorContext = {}
): Promise<SingletonDoc> {
  // Read first so a PUT to a key that has no document 404s rather than
  // failing later on the revision check with a misleading 409.
  await getLive(config);

  return write(config, expectedRevision, validated(config, input), context);
}

/**
 * PATCH: each top-level key replaces that section entirely, over the draft
 * when there is one.
 *
 * A shallow merge on purpose. Deep-merging would make it impossible to remove
 * an item from an array or clear a nested field, and an editor who sends three
 * stats means three, not "three added to the five already there" (docs/API.md).
 */
export async function patchSingleton(
  config: SingletonConfig,
  expectedRevision: number,
  patch: Record<string, unknown>,
  context: ActorContext = {}
): Promise<SingletonDoc> {
  const current = await getSingleton(config);
  const merged = { ...editablePart(current), ...patch };

  // Validating the merged result, not the patch, is what stops a section-level
  // edit leaving the page in a shape the composers cannot render.
  return write(config, expectedRevision, validated(config, merged), context);
}

const auditKey = (config: SingletonConfig): Record<string, unknown> => ({
  key: config.draft.key,
});

/**
 * Put the draft live, now or at `at` (ADR-075). Nothing to publish is a 409:
 * the dashboard should only offer Publish when `draftState.hasDraft` is true.
 */
export async function publishSingleton(
  config: SingletonConfig,
  at: Date | null,
  context: ActorContext = {},
  note: string | null = null
): Promise<SingletonDoc> {
  const live = await getLive(config);
  const draft = await findDraft(config.draft.entity, config.draft.key);
  if (!draft || Object.keys(draft.data).length === 0) {
    throw new ConflictError('There are no saved changes to publish');
  }

  if (at !== null && at.getTime() > Date.now()) {
    await scheduleDraft(
      config.draft.entity,
      config.draft.key,
      at,
      context.actorId,
      live.revision,
      note
    );
    await record({
      actor: context.actorId ?? null,
      action: `${config.entity}.schedule`,
      entity: config.model.modelName,
      meta: { ...auditKey(config), at: at.toISOString() },
    });
    return getSingleton(config);
  }

  // Validated again: the schema may have tightened since the draft was saved.
  const next = validated(config, draft.data);
  const before = editablePart(narrow(config, live));
  await assertMediaKinds(config.model.modelName, next);

  const updated = await config.model
    .findOneAndUpdate(
      config.filter,
      { $set: { ...stamped(config, next), revision: draft.revision + 1 } },
      { new: true, runValidators: true }
    )
    .lean<SingletonDoc | null>();
  if (!updated) throw new NotFoundError(config.label);

  await deleteDraft(config.draft.entity, config.draft.key);
  invalidateEntity(config.entity, config.cacheKey);
  // A scheduled publish carries the note it was scheduled with.
  const version = await recordPublished(config, context, note ?? draft.note ?? null);
  await recordEdit(config, context, 'publish', before, next, version);

  return getSingleton(config);
}

/** Drop the unpublished changes, and any schedule with them. */
export async function discardSingletonDraft(
  config: SingletonConfig,
  context: ActorContext = {}
): Promise<SingletonDoc> {
  await getLive(config);
  await deleteDraft(config.draft.entity, config.draft.key);
  await record({
    actor: context.actorId ?? null,
    action: `${config.entity}.discard`,
    entity: config.model.modelName,
    meta: auditKey(config),
  });
  return getSingleton(config);
}

/** The config for a stored draft, so the scheduler can publish it. */
export function singletonConfigForDraft(entity: string, key: string): SingletonConfig | null {
  if (entity === 'page') return pageConfig(key as PageKey);
  if (entity === 'settings') return settingsConfig();
  if (entity === 'legalPage') return legalPageConfig(key);
  return null;
}
