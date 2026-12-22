import mongoose from 'mongoose';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { buildTestApp } from '../../support/build-app.js';
import { setupTestDb } from '../../support/setup-db.js';
import { expectToMatchContract } from '../../support/contract.js';
import { createTestUser } from '../../support/auth.js';
import { AuditLog, NewsletterSubscriber, PrivacyRequest } from '../../../src/models/index.js';
import { fingerprintEmail } from '../../../src/helpers/hash.helper.js';
import { config } from '../../../src/config/env.js';
import { migrateUnsubscribed } from '../../../src/services/newsletter.service.js';

/**
 * The mailing list in the dashboard (ADR-067). Role enforcement lives in
 * roles.test.ts; this file is about what the list shows and what it records.
 */

setupTestDb();

const app = buildTestApp();

let token = '';
let firstId = '';

beforeAll(async () => {
  await Promise.all(mongoose.modelNames().map((name) => mongoose.model(name).syncIndexes()));
});

const consent = { given: true as const, textVersion: '2026-10', at: new Date() };

beforeEach(async () => {
  token = (await createTestUser({ role: 'business_dev' })).token;

  const first = await NewsletterSubscriber.create({
    email: 'adaeze.nwosu@example.com',
    consent,
    ipHash: 'a'.repeat(64),
  });
  await NewsletterSubscriber.create({
    email: 'ibrahim.danladi@example.com',
    signedUpOn: 'Home · footer',
    consent,
    ipHash: 'a'.repeat(64),
  });
  // Someone who left: a fingerprint only (ADR-159).
  await NewsletterSubscriber.create({
    emailHash: 'f'.repeat(64),
    status: 'unsubscribed',
    unsubscribedAt: new Date(),
    createdAt: new Date('2026-01-05T10:00:00Z'),
  });
  firstId = first._id.toString();
});

const get = (path: string): request.Test =>
  request(app).get(path).set('Authorization', `Bearer ${token}`);

const emails = (res: request.Response): string[] =>
  (res.body as { data: { email: string }[] }).data.map((row) => row.email);

describe('listing subscribers', () => {
  it('lists the subscribed newest first, counts those who left, and audits the read', async () => {
    const res = await get('/api/v1/admin/newsletter/subscribers');

    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expectToMatchContract(res, 'get', '/api/v1/admin/newsletter/subscribers');
    expect(emails(res)).toEqual(['ibrahim.danladi@example.com', 'adaeze.nwosu@example.com']);
    expect(res.body.meta.counts).toEqual({
      subscribed: 2,
      unsubscribed: 1,
      joinedThisMonth: 2,
      joinedSinceLastExport: 2,
    });

    const audit = await AuditLog.findOne({ action: 'newsletter.list' }).lean();
    expect(audit?.meta).toMatchObject({ returned: 2, searched: false });
  });

  it('filters by N1 tab, with no tab for those who left', async () => {
    const gone = await get('/api/v1/admin/newsletter/subscribers?filter=unsubscribed');
    expect(gone.status).toBe(400);

    const recent = await get('/api/v1/admin/newsletter/subscribers?filter=joined_this_month');
    expect(emails(recent)).toHaveLength(2);
  });

  it('searches by part of an address', async () => {
    const res = await get('/api/v1/admin/newsletter/subscribers?q=NWOSU');

    expect(emails(res)).toEqual(['adaeze.nwosu@example.com']);
  });

  it('refuses an unknown query parameter', async () => {
    const res = await get('/api/v1/admin/newsletter/subscribers?status=pending');

    expect(res.status).toBe(400);
  });
});

describe('exporting the list', () => {
  it('downloads the subscribed addresses oldest first, and audits it', async () => {
    const res = await get('/api/v1/admin/newsletter/subscribers/export');

    expect(res.status).toBe(200);
    expectToMatchContract(res, 'get', '/api/v1/admin/newsletter/subscribers/export');
    expect(res.headers['content-type']).toMatch(/^text\/csv/);
    expect(res.headers['content-disposition']).toMatch(
      /attachment; filename="newsletter-subscribers-\d{4}-\d{2}-\d{2}\.csv"/
    );

    const lines = res.text.trimEnd().split('\r\n');
    expect(lines[0]).toBe('email,joined,signedUpOn');
    expect(lines.slice(1).map((line) => line.split(',')[0])).toEqual([
      'adaeze.nwosu@example.com',
      'ibrahim.danladi@example.com',
    ]);

    const audit = await AuditLog.findOne({ action: 'newsletter.export' }).lean();
    expect(audit?.meta).toEqual({ who: 'subscribed', rows: 2 });

    // Nobody has joined since, so the next "since the last export" is empty.
    const since = await get('/api/v1/admin/newsletter/subscribers/export?who=since_last_export');
    expect(since.text.trimEnd().split('\r\n')).toHaveLength(1);
  });

  it('refuses an unknown choice, everyone included (ADR-159)', async () => {
    expect((await get('/api/v1/admin/newsletter/subscribers/export?who=everyone')).status).toBe(
      400
    );
  });
});

describe('erasing a subscriber', () => {
  it('deletes the record, keeps a fingerprint and logs the request', async () => {
    const res = await request(app)
      .delete(`/api/v1/admin/newsletter/subscribers/${firstId}`)
      .set('Authorization', `Bearer ${token}`)
      .send({ note: 'Asked by email to be removed and to have their data deleted.' });

    expect(res.status).toBe(204);
    expectToMatchContract(res, 'delete', '/api/v1/admin/newsletter/subscribers/{id}');
    expect(await NewsletterSubscriber.findById(firstId)).toBeNull();

    const logged = await PrivacyRequest.findOne({ kind: 'subscriber_removal' }).lean();
    expect(logged?.emailHash).toBe(
      fingerprintEmail('adaeze.nwosu@example.com', config.IP_HASH_SALT)
    );
    expect(logged?.note).toContain('Asked by email');
    expect(JSON.stringify(logged)).not.toContain('adaeze');

    const audit = await AuditLog.findOne({ action: 'newsletter.delete' }).lean();
    expect(audit?.entityId?.toString()).toBe(firstId);
  });

  it('refuses an id that is not one', async () => {
    const res = await request(app)
      .delete('/api/v1/admin/newsletter/subscribers/nope')
      .set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(400);
  });

  it('is a 404 for one that is not there', async () => {
    const res = await request(app)
      .delete('/api/v1/admin/newsletter/subscribers/665f1a2b3c4d5e6f70819293')
      .set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(404);
    expectToMatchContract(res, 'delete', '/api/v1/admin/newsletter/subscribers/{id}');
  });
});

describe('the unsubscribed migration (ADR-159)', () => {
  it('reduces an old unsubscribed record to its fingerprint, once', async () => {
    const old = await NewsletterSubscriber.create({
      email: 'former@example.com',
      status: 'unsubscribed',
      unsubscribedAt: new Date(),
      consent,
      ipHash: 'a'.repeat(64),
    });

    expect(await migrateUnsubscribed()).toEqual({ converted: 1 });
    expect(await migrateUnsubscribed()).toEqual({ converted: 0 });

    const stored = await NewsletterSubscriber.findById(old._id).lean();
    expect(stored).toMatchObject({
      status: 'unsubscribed',
      emailHash: fingerprintEmail('former@example.com', config.IP_HASH_SALT),
    });
    expect(stored?.email).toBeUndefined();
    expect(stored?.consent).toBeUndefined();

    // The privacy tool still finds them by the address they give.
    const manager = await createTestUser();
    const found = await request(app)
      .post('/api/v1/admin/privacy/search')
      .set('Authorization', `Bearer ${manager.token}`)
      .send({ query: 'Former@example.com' });
    expect(found.body.data.subscribers).toEqual([
      expect.objectContaining({ status: 'unsubscribed' }),
    ]);
  });
});
