import type { Request, Response } from 'express';
import { UnauthenticatedError } from '../../core/errors.js';
import {
  createGuestAuthor,
  deleteGuestAuthor,
  linkGuestAuthor,
  listGuestAuthors,
  updateGuestAuthor,
} from '../../services/guest-author.service.js';
import type { GuestAuthorWithPosts } from '../../services/guest-author.service.js';
import type { ActorContext } from '../../services/content.service.js';
import { buildExpanded } from '../../services/expand.service.js';
import {
  guestExpandTargets,
  toGuestAuthorAdmin,
} from '../../serializers/guest-author.serializer.js';
import type { GuestAuthorAdmin } from '../../types/api.js';
import { readBody, readParams } from '../../middlewares/validate.middleware.js';
import { idParams } from '../../validators/common.validator.js';
import {
  createGuestAuthorBody,
  linkGuestAuthorBody,
  updateGuestAuthorBody,
} from '../../validators/guest-author.validator.js';

/** Guest authors (ADR-087). */

const actorContext = (req: Request): ActorContext => {
  if (!req.user) throw new UnauthenticatedError();
  return { actorId: req.user.id, roles: req.user.roles };
};

async function serialize(guests: GuestAuthorWithPosts[]): Promise<GuestAuthorAdmin[]> {
  const { mediaIds, personIds } = guestExpandTargets(guests);
  const expanded = await buildExpanded(mediaIds, personIds);
  return guests.map((guest) => toGuestAuthorAdmin(guest, expanded));
}

const one = async (guest: GuestAuthorWithPosts): Promise<GuestAuthorAdmin | undefined> =>
  (await serialize([guest]))[0];

export async function listGuestAuthorsHandler(_req: Request, res: Response): Promise<void> {
  res.json({ data: await serialize(await listGuestAuthors()) });
}

export async function createGuestAuthorHandler(req: Request, res: Response): Promise<void> {
  const body = readBody(req, createGuestAuthorBody);
  res.status(201).json({ data: await one(await createGuestAuthor(body, actorContext(req))) });
}

export async function updateGuestAuthorHandler(req: Request, res: Response): Promise<void> {
  const { id } = readParams(req, idParams);
  const body = readBody(req, updateGuestAuthorBody);
  res.json({ data: await one(await updateGuestAuthor(id, body, actorContext(req))) });
}

export async function deleteGuestAuthorHandler(req: Request, res: Response): Promise<void> {
  const { id } = readParams(req, idParams);
  await deleteGuestAuthor(id, actorContext(req));
  res.status(204).end();
}

export async function linkGuestAuthorHandler(req: Request, res: Response): Promise<void> {
  const { id } = readParams(req, idParams);
  const { person, keepGuest } = readBody(req, linkGuestAuthorBody);

  const { posts, guest } = await linkGuestAuthor(id, person, keepGuest, actorContext(req));
  res.json({ data: { posts, guestAuthor: guest ? ((await one(guest)) ?? null) : null } });
}
