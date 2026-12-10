import type { Expanded, GuestAuthorAdmin } from '../types/api.js';
import type { IGuestAuthor } from '../interfaces/guest-author.interface.js';

/** A guest author for the dashboard (ADR-087). */
export function toGuestAuthorAdmin(
  guest: IGuestAuthor & { posts: number },
  expanded: Expanded
): GuestAuthorAdmin {
  return {
    id: guest._id.toHexString(),
    name: guest.name,
    organisation: guest.organisation ?? null,
    photo: guest.photo?.toHexString() ?? null,
    person: guest.person?.toHexString() ?? null,
    posts: guest.posts,
    createdAt: guest.createdAt.toISOString(),
    updatedAt: guest.updatedAt.toISOString(),
    _expanded: expanded,
  };
}

/** Which ids the previews need: photos and linked profiles. */
export function guestExpandTargets(guests: readonly IGuestAuthor[]): {
  mediaIds: string[];
  personIds: string[];
} {
  return {
    mediaIds: guests.flatMap((guest) => (guest.photo ? [guest.photo.toHexString()] : [])),
    personIds: guests.flatMap((guest) => (guest.person ? [guest.person.toHexString()] : [])),
  };
}
