import type { AdminCollection } from '../constants/content-collections.js';
import { CONTENT_RESTORE_FIELDS, CONTENT_UPDATE_SCHEMAS } from '../validators/content.validator.js';
import { findDraft } from './draft.service.js';
import { getVersion } from './version.service.js';
import { getContent } from './content.service.js';
import type { ActorContext as ContentActor, ContentDoc } from './content.service.js';
import { getContentForAdmin, publishContent, saveContent } from './content-draft.service.js';
import {
  SINGLETON_META,
  getSingleton,
  publishSingleton,
  replaceSingleton,
} from './singleton.service.js';
import type { ActorContext, SingletonConfig, SingletonDoc } from './singleton.service.js';
import { resolveLayout } from '../helpers/page-layout.helper.js';
import type { PageKey } from '../types/api.js';

/**
 * Restoring a version (ADR-076).
 *
 * A restore is an edit: the version's content goes back through the record's
 * own save path, over the revision current now, so it is validated exactly as
 * an editor's change would be and lands as a draft. With `publish` the draft
 * is then published, which records a new version. History itself is never
 * rewritten, so restoring is always undoable.
 */

const restoredNote = (number: number): string => `Restored version ${String(number)}`;

export async function restoreSingletonVersion(
  config: SingletonConfig,
  number: number,
  publish: boolean,
  context: ActorContext = {}
): Promise<SingletonDoc> {
  const current = await getSingleton(config);
  const version = await getVersion(config.draft.entity, config.draft.key, number);

  const body = Object.fromEntries(
    Object.entries(version.data).filter(([field]) => !SINGLETON_META.has(field))
  );
  // A legal page's status applies at once (ADR-057), so a draft restore keeps
  // the status it has now rather than publishing or withdrawing the page.
  if (!publish && 'status' in current) body.status = current.status;
  // A page version saved before a section was added lacks it in its layout.
  if (config.entity === 'page' && Array.isArray(body.layout)) {
    body.layout = resolveLayout(config.draft.key as PageKey, body.layout);
  }

  await replaceSingleton(config, current.revision, body, context);

  const draft = await findDraft(config.draft.entity, config.draft.key);
  if (publish && draft !== null && Object.keys(draft.data).length > 0) {
    return publishSingleton(config, null, context, restoredNote(number));
  }
  return getSingleton(config);
}

export async function restoreContentVersion(
  collection: AdminCollection,
  id: string,
  number: number,
  publish: boolean,
  context: ContentActor = {}
): Promise<ContentDoc> {
  const current = await getContentForAdmin(collection, id);
  const version = await getVersion(collection, id, number);

  const picked = Object.fromEntries(
    CONTENT_RESTORE_FIELDS[collection]
      .filter((field) => version.data[field] !== undefined)
      .map((field) => [field, version.data[field]])
  );
  // The request schema, as for an edit: sanitising, and the cross-field rules.
  const body = CONTENT_UPDATE_SCHEMAS[collection].parse(picked) as Record<string, unknown>;

  await saveContent(collection, id, current.revision, body, context);

  if (publish) {
    const live = await getContent(collection, id);
    const draft = await findDraft(collection, id);
    const changed = draft !== null && Object.keys(draft.data).length > 0;
    if (live.status !== 'published' || changed) {
      return publishContent(collection, id, null, context, restoredNote(number));
    }
  }
  return getContentForAdmin(collection, id);
}
