import mongoose from 'mongoose';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { buildTestApp } from '../../support/build-app.js';
import { setupTestDb } from '../../support/setup-db.js';
import { createTestUser } from '../../support/auth.js';
import { registeredAdminRoutes } from '../../support/routes.js';
import { runSeed } from '../../../scripts/seed.js';
import { USER_ROLES } from '../../../src/constants/enums.js';
import type { UserRole } from '../../../src/types/api.js';

/**
 * The single home for role enforcement (ADR-029), and the route inventory that
 * keeps it honest (ADR-034).
 *
 * The list of admin routes is *derived from the Express router stack*, not
 * hand-maintained. A hand-written list is only as complete as whoever last
 * remembered to extend it — and the bug this exists to catch is precisely a
 * route reaching production without the guard the matrix promises. With the
 * list derived, adding an unguarded route fails here automatically.
 */

setupTestDb();

const app = buildTestApp();

type Method = 'get' | 'post' | 'patch' | 'delete' | 'put';

/** Roles permitted per route pattern, from the matrix in docs/API.md. */
const MATRIX: Record<string, readonly UserRole[]> = {
  '/api/v1/admin/users': [],
  '/api/v1/admin/users/:id': [],
  '/api/v1/admin/users/:id/revoke-sessions': [],
  '/api/v1/admin/audit-logs': [],

  '/api/v1/admin/content/:collection': ['editor', 'hr'],
  '/api/v1/admin/content/:collection/:id': ['editor', 'hr'],
  '/api/v1/admin/content/:collection/reorder': ['editor', 'hr'],
  '/api/v1/admin/content/:collection/:id/publish': ['editor', 'hr'],
  '/api/v1/admin/content/:collection/:id/unpublish': ['editor', 'hr'],
  // Drafts and schedules follow the item they belong to (ADR-075).
  '/api/v1/admin/content/:collection/:id/draft': ['editor', 'hr'],
  '/api/v1/admin/content/:collection/:id/schedule': ['editor', 'hr'],
  // Version history follows the record it belongs to (ADR-076).
  '/api/v1/admin/content/:collection/:id/versions': ['editor', 'hr'],
  '/api/v1/admin/content/:collection/:id/versions/:number': ['editor', 'hr'],
  '/api/v1/admin/content/:collection/:id/versions/:number/restore': ['editor', 'hr'],

  // Pages and settings are the site's own structure: editor and above, and no
  // HR, whose grant is the jobs collection rather than the pages it appears on.
  '/api/v1/admin/pages/:key': ['editor'],
  '/api/v1/admin/pages/:key/publish': ['editor'],
  '/api/v1/admin/pages/:key/draft': ['editor'],
  '/api/v1/admin/pages/:key/schedule': ['editor'],
  '/api/v1/admin/settings': ['editor'],
  '/api/v1/admin/settings/publish': ['editor'],
  '/api/v1/admin/settings/draft': ['editor'],
  '/api/v1/admin/settings/schedule': ['editor'],
  // Legal pages are site content like any page (ADR-057).
  '/api/v1/admin/legal/:key': ['editor'],
  '/api/v1/admin/legal/:key/publish': ['editor'],
  '/api/v1/admin/legal/:key/draft': ['editor'],
  '/api/v1/admin/legal/:key/schedule': ['editor'],
  '/api/v1/admin/pages/:key/sections/:section': ['editor'],
  '/api/v1/admin/pages/:key/versions': ['editor'],
  '/api/v1/admin/pages/:key/versions/:number': ['editor'],
  '/api/v1/admin/pages/:key/versions/:number/restore': ['editor'],
  '/api/v1/admin/settings/versions': ['editor'],
  '/api/v1/admin/settings/versions/:number': ['editor'],
  '/api/v1/admin/settings/versions/:number/restore': ['editor'],
  '/api/v1/admin/legal/:key/versions': ['editor'],
  '/api/v1/admin/legal/:key/versions/:number': ['editor'],
  '/api/v1/admin/legal/:key/versions/:number/restore': ['editor'],
  '/api/v1/admin/media': ['editor'],
  '/api/v1/admin/media/:id': ['editor'],
  '/api/v1/admin/media/:id/file': ['editor'],

  // Trash (ADR-077): editors list and restore, as they delete; purging is
  // administrators' only.
  '/api/v1/admin/trash': ['editor'],
  '/api/v1/admin/trash/:id/restore': ['editor'],
  '/api/v1/admin/trash/:id': [],

  // Submissions are split by who handles them: business development takes
  // client enquiries, HR takes applicants. Editors see neither.
  '/api/v1/admin/enquiries': ['business_dev'],
  '/api/v1/admin/enquiries/:id': ['business_dev'],
  '/api/v1/admin/messages': ['business_dev'],
  '/api/v1/admin/messages/:id': ['business_dev'],
  '/api/v1/admin/applications': ['hr'],
  '/api/v1/admin/applications/:id': ['hr'],
  '/api/v1/admin/applications/:id/cv': ['hr'],

  // The mailing list is business development's, like the firm's other
  // outward contact (ADR-065).
  '/api/v1/admin/newsletter/subscribers': ['business_dev'],
  '/api/v1/admin/newsletter/subscribers/export': ['business_dev'],
  '/api/v1/admin/newsletter/subscribers/:id': ['business_dev'],

  // Every user has their own bell and preferences (ADR-081).
  '/api/v1/admin/notifications': USER_ROLES.values,
  '/api/v1/admin/notifications/read-all': USER_ROLES.values,
  '/api/v1/admin/notifications/:id/read': USER_ROLES.values,
  '/api/v1/admin/me/notification-preferences': USER_ROLES.values,

  // Search, the link picker and redirects belong to the site's structure
  // (ADR-082, ADR-083).
  '/api/v1/admin/search': ['editor'],
  '/api/v1/admin/link-targets': ['editor'],
  '/api/v1/admin/redirects': ['editor'],
  '/api/v1/admin/redirects/:id': ['editor'],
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
const ROLE_GUARDS = ['requireRole', 'requireContentAccess'];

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
    password: 'a-long-enough-passphrase',
    roles: ['editor'],
  },
  'patch /api/v1/admin/users/:id': { name: 'Renamed' },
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
  'put /api/v1/admin/legal/:key': {
    status: 'published',
    title: 'Terms of Service',
    body: '<p>Terms.</p>',
  },
};

/** A query a route needs to answer 200 rather than 400. */
const QUERIES: Record<string, Record<string, string>> = {
  'get /api/v1/admin/search': { q: 'tax' },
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
  )('$name appears in the role matrix', ({ route }) => {
    expect(
      Object.keys(MATRIX),
      `${route.path} is not in the matrix. Add it, with the roles docs/API.md grants.`
    ).toContain(route.path);
  });

  it('has no matrix entry for a route that no longer exists', () => {
    const live = new Set(roleGoverned.map((route) => route.path));
    const stale = Object.keys(MATRIX).filter((path) => !live.has(path));

    expect(stale).toEqual([]);
  });

  it('guards every auth route that is not a sign-in step', () => {
    const needsSession = adminRoutes.filter(
      (route) =>
        isAuthRoute(route.path) &&
        !['/auth/login', '/auth/refresh', '/auth/logout'].some((open) => route.path.endsWith(open))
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

describe('role matrix', () => {
  const cases = roleGoverned.flatMap((route) =>
    USER_ROLES.values.map((role) => ({
      name: `${route.method.toUpperCase()} ${route.path} as ${role}`,
      route,
      role,
      // `admin` passes everything; `hr` reaches content only for jobs, which is
      // the collection the concrete path uses.
      permitted: role === 'admin' || (MATRIX[route.path] ?? []).includes(role),
    }))
  );

  it.each(cases)('$name', async ({ route, role, permitted }) => {
    const { token } = await createTestUser({ roles: [role] });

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
  it('stops HR reaching a collection other than jobs', async () => {
    const hr = await createTestUser({ roles: ['hr'] });

    const res = await request(app)
      .get('/api/v1/admin/content/insights')
      .set('Authorization', `Bearer ${hr.token}`);

    expect(res.status).toBe(403);
  });

  it('lets an editor reach every collection', async () => {
    const editor = await createTestUser({ roles: ['editor'] });

    for (const collection of ['practice-areas', 'people', 'insights', 'faqs']) {
      const res = await request(app)
        .get(`/api/v1/admin/content/${collection}`)
        .set('Authorization', `Bearer ${editor.token}`);

      expect(res.status, collection).toBe(200);
    }
  });
});

describe('field-level access', () => {
  it('refuses a content import from anyone but an admin (ADR-059)', async () => {
    const editor = await createTestUser({ roles: ['editor'] });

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
    const { token } = await createTestUser({ roles: ['admin'] });

    const res = await send(route, token);

    // A 4xx gets `no-store` from the error branch of the cache middleware, so
    // asserting the header on one would pass with `noStore` deleted from the
    // route. Only a real success exercises the guard.
    expect(res.status, `${route.path} sent ${String(res.status)}`).toBeLessThan(400);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.headers.etag, 'an ETag invites a conditional cache').toBeUndefined();
  });
});
