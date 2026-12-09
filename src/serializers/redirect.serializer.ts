import { REDIRECTS } from '../config/constants.js';
import type { IRedirect } from '../interfaces/redirect.interface.js';
import type { RedirectAdmin, RedirectResolution } from '../types/api.js';

/** Redirects for the dashboard and for the site (ADR-083). */

/** Visits on the last 30 UTC days, today included. */
export function hitsLast30Days(redirect: Pick<IRedirect, 'hits'>, now = new Date()): number {
  const cutoff = new Date(now.getTime() - (REDIRECTS.hitDays - 1) * 24 * 60 * 60 * 1000)
    .toISOString()
    .slice(0, 10);

  return redirect.hits.filter((hit) => hit.day >= cutoff).reduce((sum, hit) => sum + hit.count, 0);
}

export function toRedirectAdmin(redirect: IRedirect): RedirectAdmin {
  return {
    id: redirect._id.toHexString(),
    from: redirect.from,
    to: redirect.to,
    type: redirect.type,
    source: redirect.source,
    note: redirect.note ?? null,
    hitsLast30Days: hitsLast30Days(redirect),
    createdAt: redirect.createdAt.toISOString(),
    updatedAt: redirect.updatedAt.toISOString(),
  };
}

export const toRedirectResolution = (
  redirect: Pick<IRedirect, 'to' | 'type'>
): RedirectResolution => ({
  to: redirect.to,
  type: redirect.type,
});
