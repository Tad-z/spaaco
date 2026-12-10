import type { Types } from 'mongoose';
import { REDIRECTS } from '../config/constants.js';
import { ConflictError, NotFoundError, ValidationError } from '../core/errors.js';
import { logger } from '../core/logger.js';
import { toSkip } from '../helpers/pagination.helper.js';
import {
  isExternalTarget,
  normaliseRedirectPath,
  normaliseRedirectTarget,
} from '../helpers/redirect-path.helper.js';
import { Redirect } from '../models/index.js';
import { record } from './audit.service.js';
import type { IRedirect } from '../interfaces/redirect.interface.js';
import type { RedirectSource, RedirectType } from '../types/api.js';

/**
 * Redirects (ADR-083): kept by hand, or created when a live item's address
 * changes. Two rules keep them cheap to follow: no chains (a target that is
 * itself redirected is followed to its end, and redirects that pointed at a
 * moved path are rewritten), and no loops (refused, or for a rename, resolved
 * by dropping the redirect the rename made obsolete).
 */

export interface RedirectInput {
  readonly from?: string;
  readonly to?: string;
  readonly type?: RedirectType;
  readonly note?: string | null;
}

interface Actor {
  readonly actorId?: Types.ObjectId;
}

const escapeRegex = (value: string): string => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const invalid = (path: string, message: string): ValidationError =>
  new ValidationError('The redirect is not valid', [{ path, message }]);

function fromPath(input: string): string {
  const path = normaliseRedirectPath(input);
  if (path === null) throw invalid('from', 'must be a path on the site, starting with /');
  return path;
}

function target(input: string): string {
  const to = normaliseRedirectTarget(input);
  if (to === null) throw invalid('to', 'must be a path starting with / or an http(s) URL');
  return to;
}

/** The path a target lands on, for following chains; null for an external URL. */
const landingPath = (to: string): string | null =>
  isExternalTarget(to) ? null : normaliseRedirectPath(to);

/** Follow `to` through existing redirects to where it really ends. */
async function collapse(from: string, to: string, self?: Types.ObjectId): Promise<string> {
  let current = to;

  for (let hop = 0; hop <= REDIRECTS.maxHops; hop += 1) {
    const landing = landingPath(current);
    if (landing === from) throw invalid('to', 'this would send the old link back to itself');
    if (landing === null) return current;

    const next = await Redirect.findOne({
      from: landing,
      ...(self === undefined ? {} : { _id: { $ne: self } }),
    })
      .select('to')
      .lean<{ to: string } | null>();
    if (!next) return current;
    current = next.to;
  }

  throw invalid('to', 'the target is a chain of redirects too long to follow');
}

/** Point every redirect that led to `from` straight at `to` instead. */
async function rewriteInbound(from: string, to: string, self: Types.ObjectId): Promise<void> {
  const landing = landingPath(to);
  // One that would now point at itself has no purpose left.
  if (landing !== null) await Redirect.deleteMany({ from: landing, to: from, _id: { $ne: self } });
  await Redirect.updateMany({ to: from, _id: { $ne: self } }, { $set: { to } });
}

const isDuplicateKey = (error: unknown): boolean =>
  error instanceof Error && 'code' in error && (error as { code: unknown }).code === 11000;

const taken = (): ConflictError =>
  new ConflictError('That old link already has a redirect', [
    { path: 'from', message: 'edit the existing redirect instead' },
  ]);

export async function listRedirects(options: {
  q?: string;
  source?: RedirectSource;
  page: number;
  pageSize: number;
}): Promise<{ items: IRedirect[]; total: number }> {
  const filter: Record<string, unknown> = {};
  if (options.source !== undefined) filter.source = options.source;
  if (options.q !== undefined && options.q !== '') {
    const pattern = new RegExp(escapeRegex(options.q), 'i');
    filter.$or = [{ from: pattern }, { to: pattern }];
  }

  const [items, total] = await Promise.all([
    Redirect.find(filter)
      .sort({ createdAt: -1, _id: -1 })
      .skip(toSkip(options.page, options.pageSize))
      .limit(options.pageSize)
      .lean<IRedirect[]>(),
    Redirect.countDocuments(filter),
  ]);
  return { items, total };
}

export async function createRedirect(
  input: Required<Pick<RedirectInput, 'from' | 'to'>> & RedirectInput,
  context: Actor = {}
): Promise<IRedirect> {
  const from = fromPath(input.from);
  if (await Redirect.exists({ from })) throw taken();
  const to = await collapse(from, target(input.to));

  let created: IRedirect;
  try {
    created = (
      await Redirect.create({
        from,
        to,
        type: input.type ?? 301,
        source: 'manual',
        note: input.note ?? null,
        createdBy: context.actorId ?? null,
      })
    ).toObject<IRedirect>();
  } catch (error) {
    if (isDuplicateKey(error)) throw taken();
    throw error;
  }

  await rewriteInbound(from, to, created._id);
  await audit('create', created, context);
  return created;
}

export async function updateRedirect(
  id: string,
  input: RedirectInput,
  context: Actor = {}
): Promise<IRedirect> {
  const existing = await Redirect.findById(id).lean<IRedirect | null>();
  if (!existing) throw new NotFoundError('Redirect');

  const from = input.from === undefined ? existing.from : fromPath(input.from);
  if (from !== existing.from && (await Redirect.exists({ from }))) throw taken();
  const to = await collapse(
    from,
    input.to === undefined ? existing.to : target(input.to),
    existing._id
  );

  const set: Record<string, unknown> = { from, to };
  if (input.type !== undefined) set.type = input.type;
  if (input.note !== undefined) set.note = input.note;

  let updated: IRedirect | null;
  try {
    updated = await Redirect.findByIdAndUpdate(
      id,
      { $set: set },
      { new: true, runValidators: true }
    ).lean<IRedirect | null>();
  } catch (error) {
    if (isDuplicateKey(error)) throw taken();
    throw error;
  }
  if (!updated) throw new NotFoundError('Redirect');

  await rewriteInbound(from, to, updated._id);
  await audit('update', updated, context);
  return updated;
}

export async function deleteRedirect(id: string, context: Actor = {}): Promise<void> {
  const existing = await Redirect.findByIdAndDelete(id).lean<IRedirect | null>();
  if (!existing) throw new NotFoundError('Redirect');
  await audit('delete', existing, context);
}

/**
 * A live item's public address changed: send the old one to the new one.
 *
 * The new path now has content, so any redirect away from it is dropped first
 * (renaming back undoes the earlier redirect instead of looping). Redirects
 * that pointed at the old path are rewritten, so a third rename never builds
 * a chain.
 */
export async function redirectOnRename(
  oldPath: string,
  newPath: string,
  context: Actor = {}
): Promise<void> {
  const from = fromPath(oldPath);
  const to = fromPath(newPath);
  if (from === to) return;

  await Redirect.deleteMany({ from: to });
  const saved = await Redirect.findOneAndUpdate(
    { from },
    {
      $set: { to, type: 301, source: 'auto' },
      $setOnInsert: { note: null, hits: [], createdBy: context.actorId ?? null },
    },
    { upsert: true, new: true, runValidators: true }
  ).lean<IRedirect | null>();
  if (!saved) return;

  await rewriteInbound(from, to, saved._id);
  await audit('auto', saved, context);
}

/**
 * A path has content again, such as a leaver's profile published once more
 * (ADR-087): the automatic redirect away from it goes. A hand-made one stays.
 */
export async function clearAutoRedirectFrom(path: string, context: Actor = {}): Promise<void> {
  const from = normaliseRedirectPath(path);
  if (from === null) return;

  const existing = await Redirect.findOneAndDelete({
    from,
    source: 'auto',
  }).lean<IRedirect | null>();
  if (existing) await audit('delete', existing, context);
}

/** The redirect for a visitor's path, if there is one. */
export async function resolveRedirect(path: string): Promise<IRedirect | null> {
  const from = normaliseRedirectPath(path);
  if (from === null) return null;
  return Redirect.findOne({ from }).select('to type').lean<IRedirect | null>();
}

const today = (): string => new Date().toISOString().slice(0, 10);

/**
 * Count a visit without holding up the answer: increment today's counter, or
 * start it (keeping the last 30 days). If two first visits race, the loser's
 * push matches nothing and it increments the winner's entry instead.
 */
export async function countHit(id: Types.ObjectId): Promise<void> {
  const day = today();
  const increment = (): Promise<{ matchedCount: number }> =>
    Redirect.updateOne({ _id: id, 'hits.day': day }, { $inc: { 'hits.$.count': 1 } });

  if ((await increment()).matchedCount > 0) return;

  const pushed = await Redirect.updateOne(
    { _id: id, 'hits.day': { $ne: day } },
    { $push: { hits: { $each: [{ day, count: 1 }], $slice: -REDIRECTS.hitDays } } }
  );
  if (pushed.matchedCount === 0) await increment();
}

/** Fire and forget: a failed count is logged, never surfaced to the visitor. */
export function countHitInBackground(id: Types.ObjectId): void {
  countHit(id).catch((error: unknown) => {
    logger.warn({ err: error }, 'failed to count a redirect visit');
  });
}

async function audit(action: string, redirect: IRedirect, context: Actor): Promise<void> {
  await record({
    actor: context.actorId ?? null,
    action: `redirects.${action}`,
    entity: 'Redirect',
    entityId: redirect._id,
    meta: { from: redirect.from, to: redirect.to },
  });
}
