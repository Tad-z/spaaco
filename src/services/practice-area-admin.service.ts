import { Types } from 'mongoose';
import { ConflictError } from '../core/errors.js';
import { Insight } from '../models/index.js';
import { publicPathFor } from '../helpers/redirect-path.helper.js';
import { createContent, getContent } from './content.service.js';
import type { ActorContext, ContentDoc } from './content.service.js';
import { getContentForAdmin, unpublishContent } from './content-draft.service.js';
import { redirectOnRename } from './redirect.service.js';

/**
 * Duplicate and archive, from a practice area's page in the dashboard
 * (ADR-086). Everything else about an area is the generic content CRUD.
 */

/** What a copy takes from its source: the page's content, never its people or address. */
const COPIED_FIELDS = [
  'summary',
  'homeSummary',
  'heroIntro',
  'image',
  'heroImages',
  'overview',
  'coreServices',
  'approach',
  'industries',
  'showInFooter',
] as const;

export interface DuplicateInput {
  readonly title: string;
  readonly slug?: string;
  readonly copyContent: boolean;
}

/** A new draft area: a copy of the source's content, or the template. */
export async function duplicatePracticeArea(
  id: string,
  input: DuplicateInput,
  context: ActorContext = {}
): Promise<ContentDoc> {
  // Includes any staged edits: the editor copies the page as they see it.
  const source = await getContentForAdmin('practice-areas', id);

  const copied = input.copyContent
    ? Object.fromEntries(
        COPIED_FIELDS.filter((field) => source[field] !== undefined).map((field) => [
          field,
          source[field],
        ])
      )
    : {};

  return createContent(
    'practice-areas',
    {
      ...copied,
      title: input.title,
      shortLabel: input.title,
      // A copy joins the Home tabs only when an editor puts it there.
      featuredOnHome: false,
      ...(input.slug === undefined ? {} : { slug: input.slug }),
    },
    context
  );
}

/**
 * Take a live area off the site and send its address to `redirectTo`.
 * Nothing is deleted; publishing it again restores it and drops the redirect.
 */
export async function archivePracticeArea(
  id: string,
  redirectTo: string,
  context: ActorContext = {}
): Promise<ContentDoc> {
  const live = await getContent('practice-areas', id);
  if (live.status !== 'published') throw new ConflictError('Only a live practice area is archived');

  const archived = await unpublishContent('practice-areas', id, context);
  const from = publicPathFor('practice-areas', live.slug);
  if (from !== null) await redirectOnRename(from, redirectTo, context);

  return archived;
}

/**
 * Each area with `taggedPosts`, the posts of any status tagged with it: the
 * P1 list's "Tagged posts" and the archive's "25 Tagged posts" (P7, ADR-133).
 */
export async function withTaggedPosts<T extends { _id?: unknown }>(
  areas: readonly T[]
): Promise<(T & { taggedPosts: number })[]> {
  const ids = areas.map((area) => String(area._id)).filter((id) => Types.ObjectId.isValid(id));
  const rows = await Insight.aggregate<{ _id: Types.ObjectId; count: number }>([
    { $match: { practiceAreas: { $in: ids.map((id) => new Types.ObjectId(id)) } } },
    { $unwind: '$practiceAreas' },
    { $group: { _id: '$practiceAreas', count: { $sum: 1 } } },
  ]);
  const counts = new Map(rows.map((row) => [row._id.toHexString(), row.count]));
  return areas.map((area) => ({ ...area, taggedPosts: counts.get(String(area._id)) ?? 0 }));
}
