import { beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { buildTestApp } from '../../support/build-app.js';
import { setupTestDb } from '../../support/setup-db.js';
import { expectToMatchContract } from '../../support/contract.js';
import { createTestUser } from '../../support/auth.js';
import { runSeed } from '../../../scripts/seed.js';
import { Faq } from '../../../src/models/index.js';

/** The shared blocks: the header menu, the announcement bar, newsletter text, FAQ pages (ADR-102). */

setupTestDb();

const app = buildTestApp();
let token = '';
const auth = (): string => `Bearer ${token}`;
const settingsPath = '/api/v1/admin/settings';

beforeEach(async () => {
  await runSeed();
  token = (await createTestUser({ roles: ['super_admin'] })).token;
});

const patchSettings = async (
  build: (current: Record<string, unknown>) => Record<string, unknown>
): Promise<request.Response> => {
  const read = await request(app).get(settingsPath).set('Authorization', auth());
  return request(app)
    .patch(settingsPath)
    .set('Authorization', auth())
    .set('If-Match', String(read.body.data.revision))
    .send(build(read.body.data));
};

const HOUR = 60 * 60 * 1000;
const at = (offset: number): string => new Date(Date.now() + offset).toISOString();

const announcement = (startsAt: string, endsAt: string): Record<string, unknown> => ({
  show: true,
  text: 'Our offices are closed from 24 December to 1 January.',
  link: { label: 'Book a meeting', href: 'action:mandate', kind: 'action' },
  startsAt,
  endsAt,
  colour: 'slate',
  dismissible: true,
});

const site = async (): Promise<request.Response> => {
  const res = await request(app).get('/api/v1/site').expect(200);
  expectToMatchContract(res, 'get', '/api/v1/site');
  return res;
};

describe('the shared blocks', () => {
  it('serves the editor menu, the button, the bar inside its dates and the newsletter text', async () => {
    const saved = await patchSettings((current) => ({
      menu: {
        items: [
          { label: 'Home', href: '/', kind: 'internal', dropdown: null, children: [] },
          { label: 'About Us', href: '/about', kind: 'internal', dropdown: 'about', children: [] },
          {
            label: 'Responsible Business',
            href: '/responsible-business',
            kind: 'internal',
            dropdown: null,
            children: [
              { label: 'Pro Bono', href: '/responsible-business#pro-bono', kind: 'internal' },
            ],
          },
        ],
        button: { label: 'Discuss a Mandate', href: 'action:mandate', kind: 'action' },
      },
      announcement: announcement(at(-HOUR), at(HOUR)),
      newsletter: { ...(current.newsletter as object), successMessage: 'You are subscribed.' },
    }));
    expect(saved.status, JSON.stringify(saved.body)).toBe(200);
    expectToMatchContract(saved, 'patch', settingsPath);
    await request(app).post(`${settingsPath}/publish`).set('Authorization', auth()).expect(200);

    const { data } = (await site()).body;
    expect(data.nav.map((item: { label: string }) => item.label)).toEqual([
      'Home',
      'About Us',
      'Responsible Business',
    ]);
    expect(data.nav[1].children.length).toBeGreaterThan(0);
    expect(data.nav[2].children).toEqual([
      { label: 'Pro Bono', href: '/responsible-business#pro-bono', kind: 'internal' },
    ]);
    expect(data.menuButton.href).toBe('action:mandate');
    expect(data.announcement.colour).toBe('slate');
    expect(data.footer.newsletter.successMessage).toBe('You are subscribed.');
  });

  it('hides the bar before its start date', async () => {
    const saved = await patchSettings(() => ({
      announcement: announcement(at(HOUR), at(2 * HOUR)),
    }));
    expect(saved.status).toBe(200);
    await request(app).post(`${settingsPath}/publish`).set('Authorization', auth()).expect(200);

    expect((await site()).body.data.announcement).toBeNull();
  });

  it('serves the pages an FAQ shows on', async () => {
    const faq = await Faq.findOne({ status: 'published' }).lean();
    const path = `/api/v1/admin/content/faqs/${String(faq?._id)}`;
    const saved = await request(app)
      .patch(path)
      .set('Authorization', auth())
      .set('If-Match', String(faq?.revision))
      .send({ showOn: ['home', 'discuss-a-mandate'] });
    expect(saved.status, JSON.stringify(saved.body)).toBe(200);
    expectToMatchContract(saved, 'patch', '/api/v1/admin/content/faqs/{id}');
    await request(app).post(`${path}/publish`).set('Authorization', auth()).expect(200);

    const items = (await site()).body.data.faqSection.items as { id: string; showOn: unknown }[];
    expect(items.find((item) => item.id === String(faq?._id))?.showOn).toEqual([
      'home',
      'discuss-a-mandate',
    ]);
  });

  it('refuses a bar that ends before it starts', async () => {
    const res = await patchSettings(() => ({ announcement: announcement(at(HOUR), at(-HOUR)) }));

    expect(res.status).toBe(400);
  });
});
