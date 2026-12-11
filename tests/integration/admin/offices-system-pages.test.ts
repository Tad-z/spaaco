import { beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { buildTestApp } from '../../support/build-app.js';
import { setupTestDb } from '../../support/setup-db.js';
import { expectToMatchContract } from '../../support/contract.js';
import { createTestUser } from '../../support/auth.js';
import { runSeed } from '../../../scripts/seed.js';

/** Our Offices' display options and general contacts, and the system pages' text (ADR-101). */

setupTestDb();

const app = buildTestApp();
let token = '';
const auth = (): string => `Bearer ${token}`;

beforeEach(async () => {
  await runSeed();
  token = (await createTestUser({ role: 'super_admin' })).token;
});

const patch = async (path: string, body: Record<string, unknown>): Promise<request.Response> => {
  const read = await request(app).get(path).set('Authorization', auth());
  return request(app)
    .patch(path)
    .set('Authorization', auth())
    .set('If-Match', String(read.body.data.revision))
    .send(body);
};

const publish = (path: string): request.Test =>
  request(app).post(`${path}/publish`).set('Authorization', auth()).expect(200);

const DIRECTORY = [
  { key: 'general', label: 'General enquiries', email: 'lagosoffice@spaajibade.com', phone: null },
  {
    key: 'data-protection',
    label: 'Data protection',
    email: 'dataprivacy@spaajibade.com',
    phone: null,
  },
];

describe('Our Offices and the system pages', () => {
  it('serves the display options, picked contacts and system page text once published', async () => {
    const settings = await patch('/api/v1/admin/settings', {
      contactDirectory: DIRECTORY,
      notFoundPage: {
        heading: 'Page not found',
        text: 'The page may have moved. Try one of these.',
        links: [{ label: 'Our Offices', href: '/offices', kind: 'internal' }],
      },
    });
    expect(settings.status, JSON.stringify(settings.body)).toBe(200);
    expectToMatchContract(settings, 'patch', '/api/v1/admin/settings');
    await publish('/api/v1/admin/settings');

    const offices = await patch('/api/v1/admin/pages/offices', {
      officesSection: { layout: 'list', showMap: false, showHours: true, showPhoto: true },
      contactsSection: { contacts: ['data-protection', 'gone', 'general'] },
    });
    expect(offices.status, JSON.stringify(offices.body)).toBe(200);
    await publish('/api/v1/admin/pages/offices');

    const page = await request(app).get('/api/v1/pages/offices').expect(200);
    expectToMatchContract(page, 'get', '/api/v1/pages/{key}');
    expect(page.body.data.officesSection).toEqual({
      layout: 'list',
      showMap: false,
      showHours: true,
      showPhoto: true,
    });
    expect(page.body.data.generalContacts.map((entry: { key: string }) => entry.key)).toEqual([
      'data-protection',
      'general',
    ]);
    expect(page.body.data.layout).toEqual([
      'hero',
      'officesSection',
      'contactsSection',
      'faqs',
      'closingBanner',
    ]);

    const site = await request(app).get('/api/v1/site').expect(200);
    expectToMatchContract(site, 'get', '/api/v1/site');
    expect(site.body.data.systemPages.notFound.links[0].href).toBe('/offices');
    expect(site.body.data.systemPages.unsubscribe).toBeNull();
  });

  it('refuses a contact directory that uses a key twice', async () => {
    const res = await patch('/api/v1/admin/settings', {
      contactDirectory: [DIRECTORY[0], { ...DIRECTORY[1], key: 'general' }],
    });

    expect(res.status).toBe(400);
  });
});
