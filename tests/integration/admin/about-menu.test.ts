import { beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { buildTestApp } from '../../support/build-app.js';
import { setupTestDb } from '../../support/setup-db.js';
import { expectToMatchContract } from '../../support/contract.js';
import { createTestUser } from '../../support/auth.js';
import { runSeed } from '../../../scripts/seed.js';

/** The About sections name the About Us menu (ADR-085). */

setupTestDb();

const app = buildTestApp();
let token = '';
const auth = (): string => `Bearer ${token}`;
const page = '/api/v1/admin/pages/about';

beforeEach(async () => {
  await runSeed();
  token = (await createTestUser({ roles: ['super_admin'] })).token;
});

const patchAbout = async (
  build: (current: Record<string, Record<string, unknown>>) => Record<string, unknown>
): Promise<request.Response> => {
  const read = await request(app).get(page).set('Authorization', auth());
  return request(app)
    .patch(page)
    .set('Authorization', auth())
    .set('If-Match', String(read.body.data.revision))
    .send(build(read.body.data));
};

const aboutMenu = async (): Promise<{ label: string; href: string }[]> => {
  const res = await request(app).get('/api/v1/site');
  expectToMatchContract(res, 'get', '/api/v1/site');
  const nav = res.body.data.nav as { href: string; children: { label: string; href: string }[] }[];
  return nav.find((item) => item.href === '/about')?.children ?? [];
};

describe('the About Us menu', () => {
  it('follows the section menu names and switches once About is published', async () => {
    const saved = await patchAbout((current) => ({
      missionSection: { ...current.missionSection, menuName: 'Our Purpose' },
      stats: { ...current.stats, showInMenu: true },
      principles: { ...current.principles, showInMenu: false },
      awardsList: { ...current.awardsList, paragraph: 'Ranked by the leading guides.' },
    }));
    expect(saved.status, JSON.stringify(saved.body)).toBe(200);
    await request(app).post(`${page}/publish`).set('Authorization', auth()).expect(200);

    expect(await aboutMenu()).toEqual([
      { label: 'Our Story', href: '/about#story', kind: 'internal' },
      { label: 'Our Track Record', href: '/about#track-record', kind: 'internal' },
      { label: 'Our Purpose', href: '/about#mission', kind: 'internal' },
      { label: 'Recognition', href: '/about#recognition', kind: 'internal' },
    ]);
    const about = await request(app).get('/api/v1/pages/about');
    expect(about.body.data.awardsList.paragraph).toBe('Ranked by the leading guides.');
  });

  it('keeps the settings anchors until a section is given a menu name', async () => {
    const labels = (await aboutMenu()).map((link) => link.label);

    expect(labels).toEqual([
      'Our Story',
      'Mission, Vision & Values',
      'Our Principles',
      'Recognition',
    ]);
  });

  it('refuses an over-long menu name', async () => {
    const res = await patchAbout((current) => ({
      story: { ...current.story, menuName: 'x'.repeat(61) },
    }));

    expect(res.status).toBe(400);
  });
});
