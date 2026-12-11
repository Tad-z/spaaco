import mongoose from 'mongoose';
import type { Model, Types } from 'mongoose';
import { CONTENT_COLLECTIONS } from '../constants/content-collections.js';
import type { AdminCollection } from '../constants/content-collections.js';
import { mediaRefsFor } from '../constants/media-refs.js';
import { ConflictError } from '../core/errors.js';
import { valuesAt } from '../helpers/path.helper.js';
import { Draft, Insight, Media } from '../models/index.js';
import { record } from './audit.service.js';
import { invalidateEntity } from './cache.service.js';
import { writeContentLive } from './content.service.js';
import { getTrashItem, removeTrashItem } from './trash.service.js';
import { restorePageSection } from './page-section.service.js';
import type { TrashDoc } from './trash.service.js';

/**
 * Putting a Trash item back (ADR-077), with the id it had, so every reference
 * to it works again. The checks a fresh write would make that a re-insert
 * would skip are made here: the slug must still be free, and the media files
 * it uses must be in the library.
 */

export type RestoreAs = 'draft' | 'live';

export interface RestoreContext {
  readonly actorId?: Types.ObjectId;
}

export interface RestoredItem {
  readonly entity: string;
  readonly originalId: string;
}

const isCollection = (entity: string): entity is AdminCollection => entity in CONTENT_COLLECTIONS;

const isDuplicate = (error: unknown): boolean => (error as { code?: unknown }).code === 11000;

async function insertOriginal(
  model: Model<unknown>,
  document: Record<string, unknown>
): Promise<void> {
  try {
    await model.collection.insertOne(document);
  } catch (error) {
    if (isDuplicate(error)) {
      throw new ConflictError(
        'Something with the same id or slug exists now, so this cannot come back.'
      );
    }
    throw error;
  }
}

/** Every media id the document holds that is no longer in the library. */
async function missingMedia(
  modelName: string,
  document: Record<string, unknown>
): Promise<string[]> {
  const ids = new Set<string>();
  for (const ref of mediaRefsFor(modelName)) {
    for (const value of valuesAt(document, ref.path)) {
      if (value instanceof mongoose.Types.ObjectId) ids.add(value.toHexString());
      else if (typeof value === 'string' && mongoose.isValidObjectId(value)) ids.add(value);
    }
  }
  if (ids.size === 0) return [];

  const found = await Media.find({ _id: { $in: [...ids] } })
    .select('_id')
    .lean<{ _id: Types.ObjectId }[]>();
  const present = new Set(found.map((media) => media._id.toHexString()));
  return [...ids].filter((id) => !present.has(id));
}

async function restoreContent(
  collection: AdminCollection,
  item: TrashDoc,
  as: RestoreAs,
  context: RestoreContext
): Promise<void> {
  const config = CONTENT_COLLECTIONS[collection];
  const model = mongoose.model(config.model) as unknown as Model<unknown>;
  const document = item.data.document as Record<string, unknown> & {
    slug: string;
    revision: number;
  };
  const draft = item.data.draft as
    (Record<string, unknown> & { data: Record<string, unknown> }) | null;

  if (await model.exists({ slug: document.slug })) {
    throw new ConflictError('Its address is in use by something else now. Rename that first.', [
      { path: 'slug', message: `"${document.slug}" is taken` },
    ]);
  }
  const missing = await missingMedia(config.model, document);
  if (missing.length > 0) {
    throw new ConflictError(
      'It uses media files that are not in the library. Restore them first.',
      missing.map((id) => ({ path: 'media', message: id }))
    );
  }

  const live = as === 'live';
  await insertOriginal(model, {
    ...document,
    status: live ? 'published' : 'draft',
    publishedAt: live ? (document.publishedAt ?? new Date()) : (document.publishedAt ?? null),
  });

  const changes = draft !== null && Object.keys(draft.data).length > 0;
  if (changes && live) {
    // Live again, so its unpublished changes are a draft again (ADR-075).
    await Draft.collection.insertOne(draft).catch((error: unknown) => {
      if (!isDuplicate(error)) throw error;
    });
  } else if (changes) {
    // Not live: nothing public can change, so the changes are folded in.
    await writeContentLive(collection, item.originalId, document.revision, draft.data, {
      actorId: context.actorId,
      role: 'super_admin',
    });
  }

  invalidateEntity(config.cacheEntity, document.slug);
}

async function restoreMedia(item: TrashDoc): Promise<void> {
  await insertOriginal(
    Media as unknown as Model<unknown>,
    item.data.document as Record<string, unknown>
  );
}

export async function restoreTrashItem(
  id: string,
  as: RestoreAs,
  context: RestoreContext = {}
): Promise<RestoredItem> {
  const item = await getTrashItem(id);

  if (item.entity === 'media') await restoreMedia(item);
  else if (isCollection(item.entity)) await restoreContent(item.entity, item, as, context);
  else if (item.entity === 'pageSection') await restorePageSection(item, as, context);
  else throw new ConflictError(`Items of kind "${item.entity}" cannot be restored`);

  await removeTrashItem(item._id);
  await record({
    actor: context.actorId ?? null,
    action: 'trash.restore',
    entity: item.entity,
    meta: { originalId: item.originalId, label: item.label, as },
  });

  return { entity: item.entity, originalId: item.originalId };
}

export interface RestorePreviewLine {
  readonly label: string;
  readonly value: string;
}

/** The parts of a practice area's page counted as its sections (P1: 8 sections). */
const PRACTICE_AREA_SECTIONS = [
  'heroIntro',
  'keyContacts',
  'overview',
  'coreServices',
  'approach',
  'industries',
  'pinnedPublications',
  'image',
] as const;

const filled = (value: unknown): boolean =>
  Array.isArray(value) ? value.length > 0 : value !== null && value !== undefined && value !== '';

const count = (n: number, one: string, many: string): string =>
  `${String(n)} ${n === 1 ? one : many}`;

/**
 * "Comes back with" (T6-2, ADR-135): what a restore brings back. The design
 * shows it for a practice area (its sections, its key contacts and the posts
 * still tagged with it); other items have nothing to list.
 */
export async function previewTrashRestore(id: string): Promise<RestorePreviewLine[]> {
  const item = await getTrashItem(id);
  if (item.entity !== 'practice-areas') return [];

  const doc = (item.data.document ?? {}) as Record<string, unknown>;
  const sections = PRACTICE_AREA_SECTIONS.filter((field) => filled(doc[field])).length;
  const contacts = Array.isArray(doc.keyContacts) ? doc.keyContacts.length : 0;
  const tagged = await Insight.countDocuments({ practiceAreas: item.originalId });

  return [
    { label: 'Sections', value: `${String(sections)}, as they were` },
    { label: 'Contacts', value: count(contacts, 'person', 'people') },
    { label: 'Insights tagged', value: count(tagged, 'post', 'posts') },
  ];
}
