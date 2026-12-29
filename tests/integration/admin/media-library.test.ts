import mongoose from 'mongoose';
import sharp from 'sharp';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { buildTestApp } from '../../support/build-app.js';
import { setupTestDb } from '../../support/setup-db.js';
import { expectToMatchContract } from '../../support/contract.js';
import { createTestUser } from '../../support/auth.js';
import { makeInsightDoc, makePracticeAreaDoc } from '../../support/factories.js';
import { Draft, Insight, Media, PracticeArea, Redirect } from '../../../src/models/index.js';
import { runLinkReport } from '../../../src/services/link-report.service.js';

/**
 * The media library's folders, tags, bulk upload, bulk Trash and the broken
 * and unused report (ADR-096, ADR-097). Single-file uploads are in
 * media.test.ts.
 */

setupTestDb();

const app = buildTestApp();
const base = '/api/v1/admin/media';

let token = '';
const auth = (): string => `Bearer ${token}`;

beforeAll(async () => {
  await Promise.all(mongoose.modelNames().map((name) => mongoose.model(name).syncIndexes()));
});

beforeEach(async () => {
  token = (await createTestUser({ role: 'super_admin' })).token;
});

const png = async (): Promise<Buffer> =>
  sharp({ create: { width: 64, height: 48, channels: 3, background: '#123456' } })
    .png()
    .toBuffer();

const pdf = Buffer.from(
  '%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n'
);

/** An iPhone photo's first bytes: an ISO-BMFF `ftyp` box with the `heic` brand. */
const heic = Buffer.concat([
  Buffer.from('00000018667479706865696300000000', 'hex'),
  Buffer.alloc(64),
]);

const makeFolder = (name: string, parent?: string): request.Test =>
  request(app)
    .post(`${base}/folders`)
    .set('Authorization', auth())
    .send(parent === undefined ? { name } : { name, parent });

describe('folders and tags', () => {
  it('makes a folder inside another and counts the files in it', async () => {
    const events = await makeFolder('Events');
    expect(events.status, JSON.stringify(events.body)).toBe(201);
    expectToMatchContract(events, 'post', '/api/v1/admin/media/folders');

    const luncheon = await makeFolder('18th Annual Business Luncheon', events.body.data.id);
    await request(app)
      .post(base)
      .set('Authorization', auth())
      .field('alt', 'Guests at the luncheon')
      .field('folder', luncheon.body.data.id)
      .field('tags', 'Luncheon 2026')
      .field('tags', 'Event')
      .attach('file', await png(), 'luncheon-2026-01.png');

    const res = await request(app).get(`${base}/folders`).set('Authorization', auth());

    expectToMatchContract(res, 'get', '/api/v1/admin/media/folders');
    expect(res.body.data).toEqual([
      expect.objectContaining({
        name: '18th Annual Business Luncheon',
        parent: events.body.data.id,
        count: 1,
      }),
      expect.objectContaining({ name: 'Events', parent: null, count: 0 }),
    ]);
  });

  it('refuses a second folder of the same name at the same level, whatever its case', async () => {
    await makeFolder('Events');

    const res = await makeFolder('events');

    expect(res.status).toBe(409);
  });

  it('refuses a folder without a name', async () => {
    const res = await request(app).post(`${base}/folders`).set('Authorization', auth()).send({});

    expect(res.status).toBe(400);
  });

  it('files an upload and filters the library by folder, tag and untagged', async () => {
    const folder = (await makeFolder('People portraits')).body.data.id as string;
    const tagged = await request(app)
      .post(base)
      .set('Authorization', auth())
      .field('alt', 'A portrait')
      .field('folder', folder)
      .field('tags', 'Portrait')
      .attach('file', await png(), 'portrait.png');
    expect(tagged.body.data).toMatchObject({ folder, tags: ['Portrait'] });
    const untagged = await request(app)
      .post(base)
      .set('Authorization', auth())
      .field('alt', 'The office')
      .attach('file', await png(), 'office.png');

    const list = async (query: string): Promise<string[]> => {
      const res = await request(app).get(`${base}?${query}`).set('Authorization', auth());
      expectToMatchContract(res, 'get', '/api/v1/admin/media');
      return (res.body.data as { id: string }[]).map((item) => item.id);
    };

    expect(await list(`folder=${folder}`)).toEqual([tagged.body.data.id]);
    expect(await list('tag=portrait')).toEqual([tagged.body.data.id]);
    expect(await list('untagged=true')).toEqual([untagged.body.data.id]);
  });

  it('moves a file to another folder and retags it', async () => {
    const folder = (await makeFolder('Newsletters')).body.data.id as string;
    const media = await Media.create({
      kind: 'document',
      provider: 'local',
      storageKey: 'k',
      url: 'http://localhost/uploads/k.pdf',
      mimeType: 'application/pdf',
      bytes: 10,
      title: 'November newsletter',
    });

    const res = await request(app)
      .patch(`${base}/${media._id.toString()}`)
      .set('Authorization', auth())
      .set('If-Match', '0')
      .send({ folder, tags: ['Newsletter', 'newsletter', ' 2026 '] });

    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expect(res.body.data).toMatchObject({ folder, tags: ['Newsletter', '2026'] });
  });
});

describe('bulk upload (ADR-096)', () => {
  const bulk = (): request.Test => request(app).post(`${base}/bulk`).set('Authorization', auth());

  it('adds what it can and lists what it cannot, file by file', async () => {
    const folder = (await makeFolder('Events')).body.data.id as string;

    const res = await bulk()
      .field('alt', 'The 2026 luncheon')
      .field('folder', folder)
      .field('tags', 'Luncheon 2026')
      .attach('files', await png(), 'luncheon-2026-01.png')
      .attach('files', pdf, 'firm-profile_2026.pdf')
      .attach('files', heic, 'IMG_2231.HEIC');

    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expectToMatchContract(res, 'post', '/api/v1/admin/media/bulk');
    expect(res.body.data.map((r: { status: string }) => r.status)).toEqual([
      'added',
      'added',
      'failed',
    ]);
    expect(res.body.data[0].media).toMatchObject({
      kind: 'image',
      alt: 'The 2026 luncheon',
      folder,
      tags: ['Luncheon 2026'],
    });
    expect(res.body.data[1].media).toMatchObject({ kind: 'document', title: 'firm profile 2026' });
    expect(res.body.data[2].error).toEqual({
      code: 'UNSUPPORTED_MEDIA_TYPE',
      message: 'HEIC photos are not supported: convert to JPG first.',
    });
  });

  it('refuses each photo, not the batch, when there is no alt text', async () => {
    const res = await bulk()
      .attach('files', await png(), 'a.png')
      .attach('files', pdf, 'b.pdf');

    expect(res.body.data.map((r: { status: string }) => r.status)).toEqual(['failed', 'added']);
    expect(res.body.data[0].error.code).toBe('VALIDATION_ERROR');
  });

  it('refuses a folder that does not exist', async () => {
    const res = await bulk()
      .field('folder', new mongoose.Types.ObjectId().toHexString())
      .attach('files', pdf, 'b.pdf');

    expect(res.status).toBe(400);
  });
});

describe('the broken and unused report (ADR-097)', () => {
  const OLD = '/wp-content/uploads/2021/03/newsletter-march-2021.pdf';
  const OWN = 'https://www.spaajibade.com/wp-content/uploads/2020/brochure.pdf';
  // Another site's WordPress upload and an outside page: neither is ours to check (ADR-158).
  const DEAD = 'https://old-partner.example/wp-content/uploads/report.pdf';
  const LIVE = 'https://www.linkedin.com/company/spa-ajibade';

  const upload = async (): Promise<string> => {
    const res = await request(app)
      .post(base)
      .set('Authorization', auth())
      .field('kind', 'document')
      .field('title', 'Newsletter: March 2021')
      .attach('file', pdf, 'newsletter-march-2021.pdf');
    return res.body.data.id as string;
  };

  const withLinks = async (): Promise<string> => {
    const insight = await Insight.create(
      makeInsightDoc({
        title: 'Newsletter: March 2021',
        body: `<p>Read <a href="${OLD}">the newsletter</a>, <a href="${OWN}">the brochure</a>, <a href="${DEAD}">the report</a> and <a href="${LIVE}">us</a>.</p>`,
      })
    );
    return insight._id.toHexString();
  };

  it('lists only our own old WordPress links, and every unused file', async () => {
    const insightId = await withLinks();
    const unusedId = await upload();
    await runLinkReport();

    const res = await request(app).get(`${base}/report`).set('Authorization', auth());

    expect(res.status).toBe(200);
    expectToMatchContract(res, 'get', '/api/v1/admin/media/report');
    expect(res.body.data.brokenLinks).toEqual([
      {
        url: OLD,
        reason: 'old_wordpress',
        places: [
          { collection: 'insights', id: insightId, label: 'Newsletter: March 2021', field: 'body' },
        ],
      },
      expect.objectContaining({ url: OWN, reason: 'old_wordpress' }),
    ]);
    expect(res.body.data.unused.items.map((m: { id: string }) => m.id)).toContain(unusedId);
    expect(res.body.data.unused.count).toBe(res.body.data.unused.items.length);
  });

  it('does not report an old link a redirect already catches', async () => {
    await withLinks();
    await Redirect.create({ from: OLD, to: '/insights' });

    const report = await runLinkReport();

    expect(report.brokenLinks.map((link) => link.url)).toEqual([OWN]);
  });

  it('reports a link to one of our pages that does not exist (ADR-164)', async () => {
    const live = await Insight.create(makeInsightDoc({ title: 'Live post', status: 'published' }));
    await Insight.create(
      makeInsightDoc({
        title: 'Links',
        body: `<p><a href="/about">a</a> <a href="/insights/${live.slug}">b</a> <a href="https://www.spaajibade.com/resources/old-post/">c</a> <a href="/insights/gone?x=1">d</a> <a href="/moved">e</a></p>`,
      })
    );
    await Redirect.create({ from: '/moved', to: '/about' });

    const report = await runLinkReport();

    expect(report.brokenLinks.map(({ url, reason }) => ({ url, reason }))).toEqual([
      { url: 'https://www.spaajibade.com/resources/old-post/', reason: 'missing_page' },
      { url: '/insights/gone?x=1', reason: 'missing_page' },
    ]);
  });

  it('points the link at a library file everywhere, with a redirect from the old address', async () => {
    const insightId = await withLinks();
    await Draft.create({
      entity: 'insights',
      key: insightId,
      revision: 1,
      data: { body: `<a href="${OLD}">draft</a>` },
    });
    const mediaId = await upload();
    await runLinkReport();

    const res = await request(app)
      .post(`${base}/report/fix-link`)
      .set('Authorization', auth())
      .send({ url: OLD, mediaId, redirect: true });

    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expectToMatchContract(res, 'post', '/api/v1/admin/media/report/fix-link');
    const file = await Media.findById(mediaId).lean();
    expect(res.body.data).toEqual({
      url: OLD,
      replacedWith: file?.url,
      places: 2,
      redirectFrom: OLD,
    });

    const insight = await Insight.findById(insightId).lean();
    expect(insight?.body).toContain(`href="${file?.url ?? ''}"`);
    expect(insight?.body).not.toContain(OLD);
    const draft = await Draft.findOne({ key: insightId }).lean<{ data: { body: string } }>();
    expect(draft?.data.body).not.toContain('/wp-content/');
    expect(await Redirect.exists({ from: OLD })).not.toBeNull();

    const report = await request(app).get(`${base}/report`).set('Authorization', auth());
    expect(report.body.data.brokenLinks.map((l: { url: string }) => l.url)).toEqual([OWN]);
    // The file is now used by the insight, so it has left the unused list.
    expect(report.body.data.unused.items.map((m: { id: string }) => m.id)).not.toContain(mediaId);
  });

  it('removes the link everywhere, keeping its words (ADR-135)', async () => {
    const insightId = await withLinks();

    const res = await request(app)
      .post(`${base}/report/fix-link`)
      .set('Authorization', auth())
      .send({ url: DEAD, remove: true });

    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expectToMatchContract(res, 'post', '/api/v1/admin/media/report/fix-link');
    expect(res.body.data).toMatchObject({ replacedWith: null, places: 1, redirectFrom: null });
    const insight = await Insight.findById(insightId).lean();
    expect(insight?.body).toContain('the report and');
    expect(insight?.body).not.toContain(DEAD);
  });

  it('refuses to redirect a link to another site', async () => {
    await withLinks();

    const res = await request(app)
      .post(`${base}/report/fix-link`)
      .set('Authorization', auth())
      .send({ url: DEAD, to: '/responsible-business', redirect: true });

    expect(res.status).toBe(400);
    expect(res.body.error.details[0].path).toBe('redirect');
  });

  it('answers 404 for a link found nowhere', async () => {
    const res = await request(app)
      .post(`${base}/report/fix-link`)
      .set('Authorization', auth())
      .send({ url: '/wp-content/uploads/nowhere.pdf', to: '/insights' });

    expect(res.status).toBe(404);
  });
});

describe('moving a selection to Trash (ADR-097)', () => {
  it('trashes the unused files and skips the ones still in use', async () => {
    const [unused, used] = await Promise.all([
      Media.create({
        kind: 'document',
        provider: 'local',
        storageKey: 'a',
        url: 'http://localhost/uploads/a.pdf',
        mimeType: 'application/pdf',
        bytes: 10,
        title: 'Old brochure',
      }),
      Media.create({
        kind: 'image',
        provider: 'local',
        storageKey: 'b',
        url: 'http://localhost/uploads/b.png',
        sizes: { sm: 's', md: 'm', lg: 'l' },
        width: 10,
        height: 10,
        mimeType: 'image/png',
        bytes: 10,
        alt: 'Tax',
      }),
    ]);
    await PracticeArea.create(makePracticeAreaDoc({ image: used._id }));

    const res = await request(app)
      .post(`${base}/trash`)
      .set('Authorization', auth())
      .send({ ids: [unused._id.toHexString(), used._id.toHexString()] });

    expect(res.status).toBe(200);
    expectToMatchContract(res, 'post', '/api/v1/admin/media/trash');
    expect(res.body.data.trashed).toEqual([unused._id.toHexString()]);
    expect(res.body.data.skipped).toEqual([
      {
        id: used._id.toHexString(),
        message: expect.stringContaining('still used by practiceAreas'),
      },
    ]);
    expect(await Media.exists({ _id: unused._id })).toBeNull();
  });

  it('refuses an empty selection', async () => {
    const res = await request(app)
      .post(`${base}/trash`)
      .set('Authorization', auth())
      .send({ ids: [] });

    expect(res.status).toBe(400);
  });
});
