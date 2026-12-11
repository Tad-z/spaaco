import { existsSync } from 'node:fs';
import { readdir } from 'node:fs/promises';
import mongoose from 'mongoose';
import sharp from 'sharp';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { buildTestApp } from '../../support/build-app.js';
import { setupTestDb } from '../../support/setup-db.js';
import { expectToMatchContract } from '../../support/contract.js';
import { createTestUser } from '../../support/auth.js';
import { runSeed } from '../../../scripts/seed.js';
import { AuditLog, Draft, Faq, Insight, Media, Trash } from '../../../src/models/index.js';
import { makeInsightDoc } from '../../support/factories.js';
import { moveToTrash, purgeExpiredTrash } from '../../../src/services/trash.service.js';
import { config } from '../../../src/config/env.js';

/**
 * Trash (ADR-077): a deleted FAQ stands for the content collections, an
 * uploaded image for the media library.
 */

setupTestDb();

const app = buildTestApp();
let token = '';
const auth = (): string => `Bearer ${token}`;

beforeAll(async () => {
  await Promise.all(mongoose.modelNames().map((name) => mongoose.model(name).syncIndexes()));
});

beforeEach(async () => {
  await runSeed();
  token = (await createTestUser({ role: 'super_admin' })).token;
});

const faqs = '/api/v1/admin/content/faqs';

/** A published FAQ, optionally with an unpublished change saved as a draft. */
const liveFaq = async (draftAnswer?: string): Promise<{ id: string; slug: string }> => {
  const created = await request(app)
    .post(faqs)
    .set('Authorization', auth())
    .send({ question: 'Is this in the bin?', answer: '<p>Yes.</p>' });
  const id = created.body.data.id as string;
  const published = await request(app).post(`${faqs}/${id}/publish`).set('Authorization', auth());

  if (draftAnswer !== undefined) {
    await request(app)
      .patch(`${faqs}/${id}`)
      .set('Authorization', auth())
      .set('If-Match', String(published.body.data.revision))
      .send({ answer: draftAnswer });
  }
  return { id, slug: created.body.data.slug as string };
};

const remove = (id: string): request.Test =>
  request(app).delete(`${faqs}/${id}`).set('Authorization', auth());

const trashIdOf = async (originalId: string): Promise<string> =>
  String((await Trash.findOne({ originalId }).lean())?._id);

/** The public FAQ list carries ids, not slugs. */
const publicFaqIds = async (): Promise<string[]> =>
  ((await request(app).get('/api/v1/faqs')).body.data as { id: string }[]).map((faq) => faq.id);

describe('deleting a content item', () => {
  it('moves it to Trash: gone from the lists, listed with its days left', async () => {
    const { id } = await liveFaq();

    expect((await remove(id)).status).toBe(204);

    const admin = await request(app).get(faqs).set('Authorization', auth());
    expect(admin.body.data.map((faq: { id: string }) => faq.id)).not.toContain(id);
    expect(await Faq.exists({ _id: id })).toBeNull();

    const res = await request(app).get('/api/v1/admin/trash').set('Authorization', auth());
    expectToMatchContract(res, 'get', '/api/v1/admin/trash');
    expect(res.body.data[0]).toMatchObject({
      entity: 'faqs',
      originalId: id,
      label: 'Is this in the bin?',
      daysLeft: 30,
    });
    expect(res.body.data[0].deletedBy.username).toBeTypeOf('string');
  });
});

describe('restoring', () => {
  it('brings an item back as a draft, with its unpublished changes folded in', async () => {
    const { id } = await liveFaq('<p>Changed.</p>');
    await remove(id);

    const res = await request(app)
      .post(`/api/v1/admin/trash/${await trashIdOf(id)}/restore`)
      .set('Authorization', auth())
      .send({ as: 'draft' });

    expectToMatchContract(res, 'post', '/api/v1/admin/trash/{id}/restore');
    expect(res.body.data).toEqual({ entity: 'faqs', originalId: id });
    const restored = await Faq.findById(id).lean();
    expect(restored?.status).toBe('draft');
    expect(restored?.answer).toBe('<p>Changed.</p>');
    expect(await Trash.countDocuments()).toBe(0);
    expect(await AuditLog.exists({ action: 'trash.restore' })).toBeTruthy();
  });

  it('brings an item back live, keeping its unpublished changes as a draft', async () => {
    const { id } = await liveFaq('<p>Changed.</p>');
    await remove(id);

    await request(app)
      .post(`/api/v1/admin/trash/${await trashIdOf(id)}/restore`)
      .set('Authorization', auth())
      .send({ as: 'live' });

    expect((await Faq.findById(id).lean())?.answer).toBe('<p>Yes.</p>');
    expect(await Draft.exists({ entity: 'faqs', key: id })).toBeTruthy();
    expect(await publicFaqIds()).toContain(id);
  });

  it('refuses when its slug has been taken since', async () => {
    const { id, slug } = await liveFaq();
    await remove(id);
    await request(app)
      .post(faqs)
      .set('Authorization', auth())
      .send({ slug, question: 'A newcomer', answer: '<p>Mine now.</p>' });

    const res = await request(app)
      .post(`/api/v1/admin/trash/${await trashIdOf(id)}/restore`)
      .set('Authorization', auth())
      .send({ as: 'draft' });

    expect(res.status).toBe(409);
    expect(res.body.error.details[0].path).toBe('slug');
  });

  it('needs to know how to restore', async () => {
    const res = await request(app)
      .post('/api/v1/admin/trash/665f1a2b3c4d5e6f70819293/restore')
      .set('Authorization', auth())
      .send({});

    expect(res.status).toBe(400);
  });

  it('is a 404 for something not in Trash', async () => {
    const res = await request(app)
      .post('/api/v1/admin/trash/665f1a2b3c4d5e6f70819293/restore')
      .set('Authorization', auth())
      .send({ as: 'draft' });

    expect(res.status).toBe(404);
  });
});

describe('GET /api/v1/admin/trash/{id}/restore-preview', () => {
  it('says what a practice area comes back with (ADR-135)', async () => {
    const areaId = new mongoose.Types.ObjectId();
    await moveToTrash({
      entity: 'practice-areas',
      originalId: areaId.toHexString(),
      label: 'Aviation and Aircraft Financing',
      data: {
        document: {
          _id: areaId,
          heroIntro: 'Intro',
          overview: 'Overview',
          keyContacts: [new mongoose.Types.ObjectId(), new mongoose.Types.ObjectId()],
          industries: [],
        },
      },
    });
    await Insight.create(makeInsightDoc({ practiceAreas: [areaId] }));
    const item = await Trash.findOne({ originalId: areaId.toHexString() }).lean();

    const res = await request(app)
      .get(`/api/v1/admin/trash/${String(item?._id)}/restore-preview`)
      .set('Authorization', auth());

    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expectToMatchContract(res, 'get', '/api/v1/admin/trash/{id}/restore-preview');
    expect(res.body.data.comesBackWith).toEqual([
      { label: 'Sections', value: '3, as they were' },
      { label: 'Contacts', value: '2 people' },
      { label: 'Insights tagged', value: '1 post' },
    ]);
  });

  it('is a 404 for something not in Trash', async () => {
    const res = await request(app)
      .get('/api/v1/admin/trash/665f1a2b3c4d5e6f70819293/restore-preview')
      .set('Authorization', auth());

    expect(res.status).toBe(404);
  });
});

describe('media in Trash', () => {
  const storedFiles = async (): Promise<string[]> => {
    if (!existsSync(config.UPLOAD_DIR)) return [];
    const entries = await readdir(config.UPLOAD_DIR, { recursive: true, withFileTypes: true });
    return entries.filter((entry) => entry.isFile()).map((entry) => entry.name);
  };

  const uploadImage = async (): Promise<string> => {
    const file = await sharp({
      create: { width: 600, height: 400, channels: 3, background: '#123456' },
    })
      .png()
      .toBuffer();
    const res = await request(app)
      .post('/api/v1/admin/media')
      .set('Authorization', auth())
      .field('alt', 'A picture for the bin')
      .attach('file', file, { filename: 'bin.png', contentType: 'image/png' });
    return res.body.data.id as string;
  };

  it('keeps the stored file until the daily purge, then removes it', async () => {
    const id = await uploadImage();
    const key = (await Media.findById(id).lean())?.storageKey ?? '';
    const filesOf = async (): Promise<string[]> =>
      (await storedFiles()).filter((name) => name.includes(key.split('/').pop() ?? '-'));
    await request(app).delete(`/api/v1/admin/media/${id}`).set('Authorization', auth());

    expect((await filesOf()).length).toBeGreaterThan(0);

    await Trash.updateOne({ _id: await trashIdOf(id) }, { expiresAt: new Date(Date.now() - 1000) });
    await purgeExpiredTrash();

    expect(await filesOf()).toEqual([]);
    expect(await AuditLog.exists({ action: 'trash.purge' })).toBeTruthy();
  });

  it('restores a file as it was', async () => {
    const id = await uploadImage();
    await request(app).delete(`/api/v1/admin/media/${id}`).set('Authorization', auth());

    await request(app)
      .post(`/api/v1/admin/trash/${await trashIdOf(id)}/restore`)
      .set('Authorization', auth())
      .send({ as: 'live' });

    expect((await Media.findById(id).lean())?.alt).toBe('A picture for the bin');
  });
});

describe('the daily purge', () => {
  it('removes items older than 30 days, and only those', async () => {
    const old = await liveFaq();
    await remove(old.id);
    const recent = await request(app)
      .post(faqs)
      .set('Authorization', auth())
      .send({ question: 'Still kept?', answer: '<p>Yes.</p>' });
    await remove(recent.body.data.id as string);

    const day = 24 * 60 * 60 * 1000;
    await Trash.updateOne({ originalId: old.id }, { expiresAt: new Date(Date.now() - day) });

    expect(await purgeExpiredTrash()).toBe(1);
    expect((await Trash.find().lean()).map((item) => item.originalId)).toEqual([
      recent.body.data.id,
    ]);
  });
});
