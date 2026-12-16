import mongoose from 'mongoose';
import type { Types } from 'mongoose';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { buildTestApp } from '../../support/build-app.js';
import { setupTestDb } from '../../support/setup-db.js';
import { createTestUser } from '../../support/auth.js';
import { registeredAdminRoutes } from '../../support/routes.js';
import { runSeed } from '../../../scripts/seed.js';
import { BUILT_IN_ROLES, ROLE_PERMISSIONS } from '../../../src/constants/permissions.js';
import type { Permission } from '../../../src/constants/permissions.js';
import { Insight, Person, Role } from '../../../src/models/index.js';
import { makeInsightDoc, makePersonDoc } from '../../support/factories.js';

/**
 * The single home for access enforcement (ADR-029), and the route inventory that
 * keeps it honest (ADR-034).
 *
 * The list of admin routes is *derived from the Express router stack*, not
 * hand-maintained. A hand-written list is only as complete as whoever last
 * remembered to extend it — and the bug this exists to catch is precisely a
 * route reaching production without the guard the table promises. With the
 * list derived, adding an unguarded route fails here automatically.
 *
 * Who may call a route is derived too (ADR-079): each route names the
 * permissions that open it, and each built-in role's grants come from
 * `ROLE_PERMISSIONS`, which is the permission table in docs/API.md.
 */

setupTestDb();

const app = buildTestApp();

type Method = 'get' | 'post' | 'patch' | 'delete' | 'put';

/**
 * The permissions that open each route pattern (any one is enough), for the
 * concrete values below — so the content rows are the `jobs` collection's. A
 * key may name the method (`post /api/...`) where one path's methods differ.
 */
const MATRIX: Record<string, readonly Permission[] | 'signed_in'> = {
  '/api/v1/admin/users': ['users_roles_settings'],
  '/api/v1/admin/users/:id': ['users_roles_settings'],
  '/api/v1/admin/users/:id/revoke-sessions': ['users_roles_settings'],
  '/api/v1/admin/users/:id/role': ['users_roles_settings'],
  '/api/v1/admin/users/:id/password-reset': ['users_roles_settings'],
  '/api/v1/admin/users/:id/deactivate': ['users_roles_settings'],
  '/api/v1/admin/users/:id/reactivate': ['users_roles_settings'],
  '/api/v1/admin/users/:id/activity': ['users_roles_settings'],
  '/api/v1/admin/audit-logs': ['users_roles_settings'],
  '/api/v1/admin/roles': ['users_roles_settings'],
  '/api/v1/admin/roles/:key': ['users_roles_settings'],
  // Site settings: privacy, export and integrations (ADR-144).
  '/api/v1/admin/privacy': ['users_roles_settings'],
  '/api/v1/admin/privacy/retention': ['users_roles_settings'],
  '/api/v1/admin/privacy/search': ['users_roles_settings'],
  '/api/v1/admin/privacy/export': ['users_roles_settings'],
  '/api/v1/admin/privacy/erase': ['users_roles_settings'],
  '/api/v1/admin/privacy/requests': ['users_roles_settings'],
  '/api/v1/admin/export': ['users_roles_settings'],
  '/api/v1/admin/integrations': ['users_roles_settings'],
  '/api/v1/admin/test-mailbox': ['users_roles_settings'],

  // Jobs are Careers roles; the other collections are tested per collection
  // below, since one route serves them all.
  '/api/v1/admin/content/:collection': ['careers'],
  '/api/v1/admin/content/:collection/:id': ['careers'],
  '/api/v1/admin/content/:collection/reorder': ['careers'],
  '/api/v1/admin/content/:collection/:id/publish': ['careers'],
  '/api/v1/admin/content/:collection/:id/unpublish': ['careers'],
  '/api/v1/admin/content/:collection/:id/draft': ['careers'],
  // Versions follow their record: read to list, publish to restore (ADR-076).
  '/api/v1/admin/content/:collection/:id/versions': ['careers'],
  '/api/v1/admin/content/:collection/:id/versions/:number': ['careers'],
  '/api/v1/admin/content/:collection/:id/versions/:number/restore': ['careers'],

  // Pages, settings (the shared blocks) and legal pages: edit to read and
  // save, publish to publish or discard.
  '/api/v1/admin/pages/:key': ['edit_pages'],
  '/api/v1/admin/pages/:key/publish': ['publish_pages'],
  '/api/v1/admin/pages/:key/draft': ['publish_pages'],
  '/api/v1/admin/settings': ['edit_pages'],
  '/api/v1/admin/settings/publish': ['publish_pages'],
  '/api/v1/admin/settings/draft': ['publish_pages'],
  // Notification routing saves live, in Site settings (ADR-131).
  '/api/v1/admin/settings/notifications': ['users_roles_settings'],
  '/api/v1/admin/legal': ['edit_pages'],
  '/api/v1/admin/legal/:key': ['edit_pages'],
  '/api/v1/admin/legal/:key/approvers': ['edit_pages'],
  '/api/v1/admin/legal/:key/approval': ['edit_pages'],
  '/api/v1/admin/legal/:key/approval/send-back': ['publish_pages'],
  '/api/v1/admin/legal/:key/publish': ['publish_pages'],
  '/api/v1/admin/legal/:key/draft': ['publish_pages'],
  '/api/v1/admin/pages/:key/sections/:section': ['edit_pages'],
  '/api/v1/admin/pages/:key/versions': ['edit_pages'],
  '/api/v1/admin/pages/:key/versions/:number': ['edit_pages'],
  '/api/v1/admin/pages/:key/versions/:number/restore': ['publish_pages'],
  '/api/v1/admin/settings/versions': ['edit_pages'],
  '/api/v1/admin/settings/versions/:number': ['edit_pages'],
  '/api/v1/admin/settings/versions/:number/restore': ['publish_pages'],
  '/api/v1/admin/legal/:key/versions': ['edit_pages'],
  '/api/v1/admin/legal/:key/versions/:number': ['edit_pages'],
  '/api/v1/admin/legal/:key/versions/:number/restore': ['publish_pages'],
  '/api/v1/admin/media': ['media_library'],
  '/api/v1/admin/media/:id': ['media_library'],
  '/api/v1/admin/media/:id/file': ['media_library'],
  // Folders, bulk work and the broken and unused report (ADR-096, ADR-097).
  '/api/v1/admin/media/folders': ['media_library'],
  '/api/v1/admin/media/bulk': ['media_library'],
  '/api/v1/admin/media/trash': ['media_library'],
  '/api/v1/admin/media/report': ['media_library'],
  '/api/v1/admin/media/report/fix-link': ['media_library'],

  // Bookings and Messages: enquiries, messages and the mailing list.
  '/api/v1/admin/enquiries': ['bookings_messages'],
  '/api/v1/admin/enquiries/:id': ['bookings_messages'],
  '/api/v1/admin/messages': ['bookings_messages'],
  '/api/v1/admin/messages/:id': ['bookings_messages'],
  '/api/v1/admin/messages/:id/reply': ['bookings_messages'],
  '/api/v1/admin/messages/:id/forward': ['bookings_messages'],
  '/api/v1/admin/newsletter/subscribers': ['bookings_messages'],
  '/api/v1/admin/newsletter/subscribers/export': ['bookings_messages'],
  '/api/v1/admin/newsletter/subscribers/:id': ['bookings_messages'],
  // Bookings: the inbox, the calendar, lawyers' hours and booking settings (ADR-111 to ADR-113).
  '/api/v1/admin/bookings': ['bookings_messages'],
  '/api/v1/admin/bookings/export': ['bookings_messages'],
  '/api/v1/admin/bookings/calendar': ['bookings_messages'],
  '/api/v1/admin/bookings/:id': ['bookings_messages'],
  '/api/v1/admin/bookings/:id/status': ['bookings_messages'],
  '/api/v1/admin/bookings/:id/reschedule': ['bookings_messages'],
  '/api/v1/admin/bookings/:id/reassign': ['bookings_messages'],
  '/api/v1/admin/bookings/:id/slots': ['bookings_messages'],
  '/api/v1/admin/bookings/:id/lawyers': ['bookings_messages'],
  '/api/v1/admin/bookings/:id/notes': ['bookings_messages'],
  '/api/v1/admin/booking-settings': ['bookings_messages'],
  '/api/v1/admin/booking-lawyers': ['bookings_messages'],
  '/api/v1/admin/booking-lawyers/:id': ['bookings_messages'],
  '/api/v1/admin/booking-lawyers/:id/time-off': ['bookings_messages'],

  // Careers: applicants and their CVs.
  '/api/v1/admin/applications': ['careers'],
  '/api/v1/admin/applications/:id': ['careers'],
  '/api/v1/admin/applications/:id/cv': ['careers'],

  // Trash (ADR-077): list and restore with edit_pages; only the daily job
  // purges (ADR-132).
  '/api/v1/admin/trash': ['edit_pages'],
  '/api/v1/admin/trash/:id/restore': ['edit_pages'],
  '/api/v1/admin/trash/:id/restore-preview': ['edit_pages'],

  // Search, the link picker and redirects (ADR-082, ADR-083).
  '/api/v1/admin/search': ['edit_pages'],
  '/api/v1/admin/link-targets': ['edit_pages'],
  '/api/v1/admin/redirects': ['edit_pages'],
  '/api/v1/admin/redirects/:id': ['edit_pages'],

  // Our People: the leaver flow and guest authors (ADR-087).
  '/api/v1/admin/people/:id/leave': ['edit_any_profile'],
  '/api/v1/admin/guest-authors': ['edit_any_profile'],
  '/api/v1/admin/guest-authors/:id/link': ['edit_any_profile'],

  // Practice areas: a copy is a new draft; archiving takes a page off the site (ADR-086).
  '/api/v1/admin/content/practice-areas/:id/duplicate': ['edit_pages'],
  '/api/v1/admin/content/practice-areas/:id/archive': ['publish_pages'],
  // Insights editorial (ADR-092 to ADR-094): anyone on insights reads the
  // categories; changing them, like anything live, is approve_insights.
  'get /api/v1/admin/insight-categories': ['write_insights', 'approve_insights'],
  'post /api/v1/admin/insight-categories': ['approve_insights'],
  '/api/v1/admin/insight-categories/order': ['approve_insights'],
  '/api/v1/admin/insight-categories/:id': ['approve_insights'],
  '/api/v1/admin/insights/reviewers': ['write_insights', 'approve_insights'],
  '/api/v1/admin/insights/:id/submit': ['write_insights'],
  '/api/v1/admin/insights/:id/comments': ['approve_insights'],
  '/api/v1/admin/insights/:id/comments/:commentId': ['write_insights'],
  '/api/v1/admin/insights/:id/send-back': ['approve_insights'],
  '/api/v1/admin/insights/:id/approve': ['approve_insights'],
  '/api/v1/admin/insights/bulk': ['approve_insights'],
  '/api/v1/admin/insights/:id/unpublish': ['approve_insights'],
  '/api/v1/admin/insights/:id/duplicates': ['write_insights', 'approve_insights'],
  // Only a post's schedule can be cancelled (ADR-132).
  '/api/v1/admin/content/insights/:id/schedule': ['approve_insights'],

  // Custom pages: unpublishing with a redirect choice takes a page off the site (ADR-103).
  '/api/v1/admin/content/custom-pages/:id/archive': ['publish_pages'],
  // Responsible Business (ADR-124).
  '/api/v1/admin/stories/tag': ['publish_pages'],
  '/api/v1/admin/stories/move-candidates': ['edit_pages'],
  '/api/v1/admin/stories/move-from-insight/:id': ['publish_pages'],

  // Every signed-in account has its own bell and preferences (ADR-081).
  '/api/v1/admin/notifications': 'signed_in',
  '/api/v1/admin/notifications/read-all': 'signed_in',
  '/api/v1/admin/notifications/:id/read': 'signed_in',
  '/api/v1/admin/me/notification-preferences': 'signed_in',
};

const matrixEntry = (route: {
  method: string;
  path: string;
}): readonly Permission[] | 'signed_in' | undefined =>
  MATRIX[`${route.method} ${route.path}`] ?? MATRIX[route.path];

const grants = (
  role: (typeof BUILT_IN_ROLES.values)[number],
  route: { method: string; path: string }
): boolean => {
  const needed = matrixEntry(route) ?? [];
  return (
    needed === 'signed_in' ||
    needed.some((permission) => ROLE_PERMISSIONS[role].includes(permission))
  );
};

/** Auth routes are about having a session, not a role; auth.test.ts covers them. */
const isAuthRoute = (path: string): boolean => path.includes('/auth/');

/**
 * Authentication and authorisation are asserted separately on purpose.
 * Accepting `requireAuth` as evidence of a role guard would let a route that
 * merely needs a session pass as one that checks what that session may do —
 * dropping `requireRole('admin')` from `GET /admin/users` went unnoticed until
 * these were split.
 */
const AUTH_GUARD = 'requireAuth';
const ROLE_GUARDS = ['requirePermission', 'requireContentPermission', 'allowSignedIn'];

const adminRoutes = registeredAdminRoutes();
const roleGoverned = adminRoutes.filter((route) => !isAuthRoute(route.path));

/** Concrete values so a derived route can actually be called. */
const CONCRETE: Record<string, string> = {
  ':collection': 'jobs',
  ':key': 'home',
  ':id': '665f1a2b3c4d5e6f70819293',
  ':number': '1',
  ':section': 'hero',
};

const concretePath = (path: string): string =>
  path
    .split('/')
    .map((segment) => CONCRETE[segment] ?? segment)
    .join('/');

/** A body good enough to get past validation and reach the guard. */
const BODIES: Record<string, Record<string, unknown>> = {
  'post /api/v1/admin/users': {
    name: 'Role Check',
    email: 'role-check@spaajibade.test',
    role: 'comms_editor',
  },
  'post /api/v1/admin/users/:id/role': { role: 'author' },
  'patch /api/v1/admin/users/:id': { name: 'Renamed' },
  'post /api/v1/admin/roles': { name: 'Role check', permissions: ['edit_pages'] },
  'patch /api/v1/admin/roles/:key': { name: 'Renamed' },
  'post /api/v1/admin/content/:collection': {
    title: 'Role check',
    description: '<p>A role.</p>',
    employmentType: 'full_time',
    workMode: 'hybrid',
  },
  'patch /api/v1/admin/content/:collection/reorder': {
    ids: ['665f1a2b3c4d5e6f70819293'],
  },
  'patch /api/v1/admin/content/:collection/:id': { title: 'Renamed' },
  'post /api/v1/admin/people/:id/leave': { posts: 'firm' },
  'post /api/v1/admin/guest-authors': { name: 'Role check' },
  'post /api/v1/admin/guest-authors/:id/link': { person: '665f1a2b3c4d5e6f70819293' },
  'post /api/v1/admin/insight-categories': { name: 'Role check' },
  'put /api/v1/admin/insight-categories/order': { ids: ['665f1a2b3c4d5e6f70819293'] },
  'patch /api/v1/admin/insight-categories/:id': { name: 'Renamed' },
  'put /api/v1/admin/legal/:key': {
    status: 'published',
    title: 'Terms of Service',
    body: '<p>Terms.</p>',
  },
};

/** A query a route needs to answer 200 rather than 400. */
const QUERIES: Record<string, Record<string, string>> = {
  'get /api/v1/admin/search': { q: 'tax' },
  'get /api/v1/admin/bookings/calendar': { from: '2026-12-14', to: '2026-12-20' },
};

const send = (route: { method: string; path: string }, token?: string): request.Test => {
  const test = request(app)[route.method as Method](concretePath(route.path));
  const query = QUERIES[`${route.method} ${route.path}`];
  if (query !== undefined) test.query(query);
  if (token !== undefined) test.set('Authorization', `Bearer ${token}`);

  const body = BODIES[`${route.method} ${route.path}`];
  return body === undefined ? test : test.send(body);
};

beforeAll(async () => {
  await Promise.all(mongoose.modelNames().map((name) => mongoose.model(name).syncIndexes()));
});

describe('the route inventory', () => {
  it('finds the admin routes on the router stack', () => {
    // If this ever reads zero, every assertion below is vacuous.
    expect(adminRoutes.length).toBeGreaterThan(10);
    expect(roleGoverned.length).toBeGreaterThan(0);
  });

  it.each(
    roleGoverned.map((route) => ({ name: `${route.method.toUpperCase()} ${route.path}`, route }))
  )('$name has an explicit role guard', ({ route }) => {
    const roleGuards = route.handlers.filter((handler) => ROLE_GUARDS.includes(handler));
    const where = `${route.method.toUpperCase()} ${route.path} has handlers [${route.handlers.join(', ')}]`;

    expect(
      roleGuards,
      `${where} and no role guard among them. Every admin route must state its own access.`
    ).not.toEqual([]);
    expect(route.handlers, `${where} and is unauthenticated.`).toContain(AUTH_GUARD);
  });

  it.each(
    roleGoverned.map((route) => ({ name: `${route.method.toUpperCase()} ${route.path}`, route }))
  )('$name appears in the permission matrix', ({ route }) => {
    expect(
      matrixEntry(route),
      `${route.path} is not in the matrix. Add it, with the permissions docs/API.md grants.`
    ).toBeDefined();
  });

  it('has no matrix entry for a route that no longer exists', () => {
    const live = new Set(
      roleGoverned.flatMap((route) => [route.path, `${route.method} ${route.path}`])
    );
    const stale = Object.keys(MATRIX).filter((path) => !live.has(path));

    expect(stale).toEqual([]);
  });

  it('guards every auth route that is not a sign-in step', () => {
    const needsSession = adminRoutes.filter(
      (route) =>
        isAuthRoute(route.path) &&
        ![
          '/auth/login',
          '/auth/login/verify',
          '/auth/refresh',
          '/auth/logout',
          '/auth/invitations/accept',
          '/auth/password/forgot',
          '/auth/password/reset',
          '/auth/links/check',
        ].some((open) => route.path.endsWith(open))
    );

    expect(needsSession.length).toBeGreaterThan(0);
    for (const route of needsSession) {
      expect(route.handlers, `${route.path} is unauthenticated`).toContain(AUTH_GUARD);
    }
  });
});

describe('every admin route requires authentication', () => {
  it.each(
    roleGoverned.map((route) => ({ name: `${route.method.toUpperCase()} ${route.path}`, route }))
  )('$name returns 401 without a token', async ({ route }) => {
    const res = await send(route);

    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('UNAUTHENTICATED');
  });
});

describe('permission matrix', () => {
  const cases = roleGoverned.flatMap((route) =>
    BUILT_IN_ROLES.values.map((role) => ({
      name: `${route.method.toUpperCase()} ${route.path} as ${role}`,
      route,
      role,
      permitted: grants(role, route),
    }))
  );

  it.each(cases)('$name', async ({ route, role, permitted }) => {
    const { token } = await createTestUser({ role: role });

    const res = await send(route, token);

    if (permitted) {
      expect(res.status, JSON.stringify(res.body)).not.toBe(403);
    } else {
      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('FORBIDDEN');
    }
  });
});

describe('collection-level access', () => {
  const get = (path: string, token: string): request.Test =>
    request(app).get(path).set('Authorization', `Bearer ${token}`);

  /** For every built-in role, what the content collections allow on read. */
  const READS: Record<string, readonly Permission[]> = {
    insights: ['write_insights', 'approve_insights'],
    people: ['edit_any_profile', 'edit_own_profile'],
    faqs: ['edit_pages'],
    'practice-areas': ['edit_pages'],
  };

  it.each(
    Object.entries(READS).flatMap(([collection, needed]) =>
      BUILT_IN_ROLES.values.map((role) => ({
        name: `GET /content/${collection} as ${role}`,
        collection,
        role,
        permitted: needed.some((p) => ROLE_PERMISSIONS[role].includes(p)),
      }))
    )
  )('$name', async ({ collection, role, permitted }) => {
    const { token } = await createTestUser({ role: role });
    const res = await get(`/api/v1/admin/content/${collection}`, token);

    expect(res.status).toBe(permitted ? 200 : 403);
  });

  it('lets a page editor save a practice area but not publish it without publish_pages', async () => {
    await Role.create({ key: 'page_drafter', name: 'Page drafter', permissions: ['edit_pages'] });
    const { token } = await createTestUser({ role: 'page_drafter' });
    const id = '665f1a2b3c4d5e6f70819293';

    const save = await request(app)
      .patch(`/api/v1/admin/content/faqs/${id}`)
      .set('Authorization', `Bearer ${token}`)
      .set('If-Match', '1')
      .send({ question: 'Renamed?' });
    const publish = await request(app)
      .post(`/api/v1/admin/content/faqs/${id}/publish`)
      .set('Authorization', `Bearer ${token}`)
      .send({});

    expect(save.status).not.toBe(403);
    expect(publish.status).toBe(403);
  });
});

describe('own profile and own insights (ADR-079)', () => {
  const makePerson = async (lastName: string): Promise<{ _id: Types.ObjectId; revision: number }> =>
    (await Person.create(makePersonDoc({ lastName }))).toObject();

  it('lets an author edit only the profile their account is linked to', async () => {
    const mine = await makePerson('Mine');
    const theirs = await makePerson('Theirs');
    const { token } = await createTestUser({ role: 'author', person: mine._id });

    const own = await request(app)
      .patch(`/api/v1/admin/content/people/${mine._id.toString()}`)
      .set('Authorization', `Bearer ${token}`)
      .set('If-Match', String(mine.revision))
      .send({ lastName: 'Mine-Renamed' });
    const other = await request(app)
      .patch(`/api/v1/admin/content/people/${theirs._id.toString()}`)
      .set('Authorization', `Bearer ${token}`)
      .set('If-Match', String(theirs.revision))
      .send({ lastName: 'Hijacked' });
    const publish = await request(app)
      .post(`/api/v1/admin/content/people/${mine._id.toString()}/publish`)
      .set('Authorization', `Bearer ${token}`)
      .send({});

    expect(own.status, JSON.stringify(own.body)).toBe(200);
    expect(other.status).toBe(403);
    expect(publish.status).toBe(403);
  });

  it('lets an author edit their own insights only', async () => {
    const mine = await makePerson('Writer');
    const { token, user } = await createTestUser({ role: 'author', person: mine._id });

    const authored = await Insight.create(makeInsightDoc({ title: 'By me', author: mine._id }));
    const created = await Insight.create(
      makeInsightDoc({ title: 'Started by me', createdBy: user._id })
    );
    const foreign = await Insight.create(makeInsightDoc({ title: 'Not mine' }));

    const patch = (id: string, revision: number): request.Test =>
      request(app)
        .patch(`/api/v1/admin/content/insights/${id}`)
        .set('Authorization', `Bearer ${token}`)
        .set('If-Match', String(revision))
        .send({ title: 'Edited' });

    expect((await patch(authored._id.toString(), authored.revision)).status).toBe(200);
    expect((await patch(created._id.toString(), created.revision)).status).toBe(200);
    expect((await patch(foreign._id.toString(), foreign.revision)).status).toBe(403);

    const publish = await request(app)
      .post(`/api/v1/admin/content/insights/${authored._id.toString()}/publish`)
      .set('Authorization', `Bearer ${token}`)
      .send({});
    expect(publish.status).toBe(403);
  });

  it('lets a reviewer edit and approve any insight', async () => {
    const { token } = await createTestUser({ role: 'reviewer' });
    const insight = await Insight.create(makeInsightDoc({ title: 'Anyone' }));

    const publish = await request(app)
      .post(`/api/v1/admin/content/insights/${insight._id.toString()}/publish`)
      .set('Authorization', `Bearer ${token}`)
      .send({});

    expect(publish.status, JSON.stringify(publish.body)).toBe(200);
  });
});

describe('field-level access', () => {
  it('refuses a content import from anyone but a super admin (ADR-059)', async () => {
    const editor = await createTestUser({ role: 'comms_editor' });

    const res = await request(app)
      .post('/api/v1/admin/content/insights')
      .set('Authorization', `Bearer ${editor.token}`)
      .send({
        title: 'Backdated',
        format: 'article',
        categories: ['articles'],
        legacyImport: {
          source: 'wordpress',
          legacyId: 1,
          publishedAt: '2015-01-01T09:00:00+01:00',
        },
      });

    expect(res.status).toBe(403);
    expect(res.body.error.details[0].path).toBe('legacyImport');
  });
});

describe('admin responses are never cacheable', () => {
  // Seeded, so the singleton routes answer 200 rather than 404 — the whole
  // point of the assertion below is that it runs against a real payload.
  beforeEach(async () => {
    await runSeed();
  });

  /**
   * `noStore` is first in every admin guard chain, but it sets a header and
   * the cache middleware rewrites headers at `res.json()` time — so the guard
   * being present proves nothing. What matters is the header on the way out,
   * which is what a CDN or a corporate proxy actually sees.
   *
   * The exposure if this regresses: a shared cache storing
   * `GET /admin/enquiries` — names, addresses, matter summaries — and serving
   * it to a caller with no token at all.
   */
  it.each(
    roleGoverned
      // List routes only: a detail route is called with an id that does not
      // exist, so it answers 404 and would not exercise the guard.
      .filter((route) => route.method === 'get' && !route.path.includes(':'))
      .map((route) => ({ name: `${route.method.toUpperCase()} ${route.path}`, route }))
  )('$name answers no-store', async ({ route }) => {
    const { token } = await createTestUser({ role: 'super_admin' });

    const res = await send(route, token);

    // A 4xx gets `no-store` from the error branch of the cache middleware, so
    // asserting the header on one would pass with `noStore` deleted from the
    // route. Only a real success exercises the guard.
    expect(res.status, `${route.path} sent ${String(res.status)}`).toBeLessThan(400);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.headers.etag, 'an ETag invites a conditional cache').toBeUndefined();
  });
});
