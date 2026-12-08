import mongoose from 'mongoose';
import type { Types } from 'mongoose';
import { MEDIA_REF_MODELS, mediaRefsFor } from '../constants/media-refs.js';
import { CONTENT_COLLECTIONS } from '../constants/content-collections.js';
import { valuesAt } from '../helpers/path.helper.js';
import { Draft } from '../models/index.js';

/**
 * Media referenced by unpublished drafts (ADR-075).
 *
 * A file used only in a draft is still in use: deleting it would break the
 * draft when it is published. Drafts hold another model's editable shape
 * under `data`, with ids as strings, so the same registry paths are searched
 * one level down. Drafts never trigger cache invalidation, since nothing in
 * them is public, which is why this sits apart from the tagged lookup.
 */

/** Which draft `entity` values hold a given model's shape. */
function entitiesFor(modelName: string): string[] {
  const entities: string[] = [];
  if (modelName === 'Page') entities.push('page');
  if (modelName === 'Settings') entities.push('settings');
  if (modelName === 'LegalPage') entities.push('legalPage');
  for (const [collection, config] of Object.entries(CONTENT_COLLECTIONS)) {
    if (config.model === modelName) entities.push(collection);
  }
  return entities;
}

const asId = (value: unknown): string | null => {
  if (value instanceof mongoose.Types.ObjectId) return value.toHexString();
  return typeof value === 'string' && mongoose.isValidObjectId(value) ? value : null;
};

export interface DraftMediaUsage {
  readonly collection: string;
  readonly id: string;
  readonly label: string;
  readonly field: string;
}

export async function findDraftUsages(mediaId: string): Promise<DraftMediaUsage[]> {
  const perModel = await Promise.all(
    MEDIA_REF_MODELS.map(async (modelName) => {
      const entities = entitiesFor(modelName);
      if (entities.length === 0) return [];
      const refs = mediaRefsFor(modelName);

      const drafts = await Draft.find({
        entity: { $in: entities },
        $or: refs.map((ref) => ({ [`data.${ref.path}`]: mediaId })),
      })
        .select('entity key data')
        .lean<{ entity: string; key: string; data: Record<string, unknown> }[]>();

      return drafts.flatMap((draft) =>
        refs
          .filter((ref) => valuesAt(draft.data, ref.path).some((value) => asId(value) === mediaId))
          .map((ref) => ({
            collection: refs[0]?.collection ?? draft.entity,
            id: draft.key,
            label: `${draft.key} (draft)`,
            field: ref.path,
          }))
      );
    })
  );

  return perModel.flat();
}

/** Every media id any draft references, for the "unused" filter. */
export async function draftMediaIds(): Promise<Types.ObjectId[]> {
  const drafts = await Draft.find({})
    .select('entity data')
    .lean<{ entity: string; data: Record<string, unknown> }[]>();

  const ids = new Set<string>();
  for (const modelName of MEDIA_REF_MODELS) {
    const entities = new Set(entitiesFor(modelName));
    const refs = mediaRefsFor(modelName);
    for (const draft of drafts) {
      if (!entities.has(draft.entity)) continue;
      for (const ref of refs) {
        for (const value of valuesAt(draft.data, ref.path)) {
          const id = asId(value);
          if (id) ids.add(id);
        }
      }
    }
  }

  return [...ids].map((id) => new mongoose.Types.ObjectId(id));
}
