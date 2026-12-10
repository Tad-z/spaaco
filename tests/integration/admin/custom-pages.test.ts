import { beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { buildTestApp } from '../../support/build-app.js';
import { setupTestDb } from '../../support/setup-db.js';
import { expectToMatchContract } from '../../support/contract.js';
import { createTestUser } from '../../support/auth.js';
import { runSeed } from '../../../scripts/seed.js';

/** Custom pages from the section library, and library sections on a fixed page (ADR-103). */

setupTestDb();

const app = buildTestApp();
let token = '';
const auth = (): string => `Bearer ${token}`;
const base = '/api/v1/admin/content/custom-pages';

beforeEach(async () => {
  await runSeed();
  token = (await createTestUser({ roles: ['super_admin'] })).token;
});

const insightsMenu = async (): Promise<string[]> => {
  const site = await request(app).get('/api/v1/site').expect(200);
  expectToMatchContract(site, 'get', '/api/v1/site');
  const nav = site.body.data.nav as { href: string; children: { href: string }[] }[];
  return (nav.find((item) => item.href === '/insights')?.children ?? []).map((link) => link.href);
};

describe('custom pages', () => {
  it('builds a landing page in the menu, then unpublishes it with a redirect', async () => {
    const created = await request(app).post(base).set('Authorization', auth()).send({
      name: '19th Annual Business Luncheon',
      template: 'landing',
      menuPlacement: 'dropdown',
      menuParent: '/insights',
    });
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    const { id, slug, revision, sections } = created.body.data;
    expect(sections.map((section: { type: string }) => section.type)).toEqual([
      'hero',
      'eventDetails',
      'agenda',
      'speakers',
      'cta',
    ]);

    // The section library: add a gallery, hide the agenda.
    const updated = await request(app)
      .patch(`${base}/${id}`)
      .set('Authorization', auth())
      .set('If-Match', String(revision))
      .send({
        sections: [
          ...sections.map((section: { type: string }) =>
            section.type === 'agenda' ? { ...section, hidden: true } : section
          ),
          { type: 'gallery', hidden: false, heading: 'Last year', text: null, images: [] },
        ],
      });
    expect(updated.status, JSON.stringify(updated.body)).toBe(200);
    await request(app).post(`${base}/${id}/publish`).set('Authorization', auth()).expect(200);

    const page = await request(app).get(`/api/v1/custom-pages/${slug}`).expect(200);
    expectToMatchContract(page, 'get', '/api/v1/custom-pages/{slug}');
    expect(page.body.data.sections.map((section: { type: string }) => section.type)).toEqual([
      'hero',
      'eventDetails',
      'speakers',
      'cta',
      'gallery',
    ]);
    expect((await insightsMenu()).at(-1)).toBe(`/${slug}`);

    const archived = await request(app)
      .post(`${base}/${id}/archive`)
      .set('Authorization', auth())
      .send({ redirectTo: '/insights' });
    expect(archived.status, JSON.stringify(archived.body)).toBe(200);
    expectToMatchContract(archived, 'post', `${base}/{id}/archive`);

    await request(app).get(`/api/v1/custom-pages/${slug}`).expect(404);
    expect(await insightsMenu()).not.toContain(`/${slug}`);
    const resolved = await request(app)
      .get('/api/v1/redirects/resolve')
      .query({ path: `/${slug}` })
      .expect(200);
    expect(resolved.body.data.to).toBe('/insights');
  });

  it('refuses an address the site already uses', async () => {
    const res = await request(app)
      .post(base)
      .set('Authorization', auth())
      .send({ name: 'Careers', slug: 'careers' });

    expect(res.status).toBe(400);
  });

  it('404s a page that does not exist', async () => {
    await request(app).get('/api/v1/custom-pages/no-such-page').expect(404);
  });
});

describe('library sections on a fixed page', () => {
  it('serves a video added after the Careers hero', async () => {
    const path = '/api/v1/admin/pages/careers';
    const read = await request(app).get(path).set('Authorization', auth());
    const saved = await request(app)
      .patch(path)
      .set('Authorization', auth())
      .set('If-Match', String(read.body.data.revision))
      .send({
        sections: [
          {
            type: 'video',
            hidden: false,
            after: 'hero',
            title: 'A day at SPAACO',
            text: null,
            videoUrl: 'https://www.youtube.com/watch?v=example',
            video: null,
            poster: null,
          },
        ],
      });
    expect(saved.status, JSON.stringify(saved.body)).toBe(200);
    await request(app).post(`${path}/publish`).set('Authorization', auth()).expect(200);

    const page = await request(app).get('/api/v1/pages/careers').expect(200);
    expectToMatchContract(page, 'get', '/api/v1/pages/{key}');
    expect(page.body.data.sections).toMatchObject([
      { type: 'video', after: 'hero', title: 'A day at SPAACO' },
    ]);
  });

  it('refuses a section placed after one the page does not have', async () => {
    const path = '/api/v1/admin/pages/careers';
    const read = await request(app).get(path).set('Authorization', auth());
    const res = await request(app)
      .patch(path)
      .set('Authorization', auth())
      .set('If-Match', String(read.body.data.revision))
      .send({
        sections: [
          { type: 'cta', hidden: false, after: 'nope', title: 'Hi', text: null, button: null },
        ],
      });

    expect(res.status).toBe(400);
  });
});
