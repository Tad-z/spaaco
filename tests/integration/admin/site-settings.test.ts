import { beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { buildTestApp } from '../../support/build-app.js';
import { setupTestDb } from '../../support/setup-db.js';
import { expectToMatchContract } from '../../support/contract.js';
import { createTestUser } from '../../support/auth.js';
import { makeDocumentMedia, makeMedia } from '../../support/factories.js';
import { runSeed } from '../../../scripts/seed.js';
import mongoose from 'mongoose';
import {
  AuditLog,
  Booking,
  Media,
  Message,
  NewsletterSubscriber,
  PrivacyRequest,
} from '../../../src/models/index.js';
import { applyRetention } from '../../../src/services/privacy.service.js';
import { logMailer } from '../../../src/integrations/mailer/log.driver.js';

/** T1 General and Search defaults (ADR-143); Privacy and data, export, integrations (ADR-144). */

setupTestDb();

const app = buildTestApp();
let token = '';
const auth = (): string => `Bearer ${token}`;

beforeEach(async () => {
  await runSeed();
  token = (await createTestUser({ role: 'super_admin' })).token;
});

const patchSettings = async (body: Record<string, unknown>): Promise<request.Response> => {
  const read = await request(app).get('/api/v1/admin/settings').set('Authorization', auth());
  return request(app)
    .patch('/api/v1/admin/settings')
    .set('Authorization', auth())
    .set('If-Match', String(read.body.data.revision))
    .send(body);
};

describe('general settings', () => {
  it('keeps the logo, share image and search defaults, and serves them once published', async () => {
    const logo = await Media.create(makeMedia({ alt: 'S.P.A. Ajibade & Co.' }));
    const seoDefaults = {
      title: 'S.P.A. Ajibade & Co.',
      description: 'A Nigerian law firm with offices in Lagos, Abuja and Ibadan.',
    };

    const saved = await patchSettings({ logo: logo._id.toString(), seoDefaults });
    expect(saved.status, JSON.stringify(saved.body)).toBe(200);
    expectToMatchContract(saved, 'patch', '/api/v1/admin/settings');
    expect(saved.body.data._expanded[logo._id.toString()]).toMatchObject({ kind: 'media' });

    await request(app)
      .post('/api/v1/admin/settings/publish')
      .set('Authorization', auth())
      .expect(200);

    const site = await request(app).get('/api/v1/site');
    expectToMatchContract(site, 'get', '/api/v1/site');
    expect(site.body.data.settings.logo.alt).toBe('S.P.A. Ajibade & Co.');
    expect(site.body.data.settings.favicon).toBeNull();
    expect(site.body.data.settings.seoDefaults).toEqual(seoDefaults);
  });

  it('refuses a PDF as the logo', async () => {
    const pdf = await Media.create(makeDocumentMedia());

    const res = await patchSettings({ logo: pdf._id.toString() });

    expect(res.status).toBe(400);
  });
});

const EMAIL = 'chiamaka.obi@example.com';
const consent = { given: true as const, textVersion: '2026-11', at: new Date() };
const DAY = 24 * 60 * 60 * 1000;

async function seedPerson(): Promise<void> {
  await Booking.create({
    reference: 'BKG-AAA111',
    fullName: 'Chiamaka Obi',
    email: EMAIL,
    phone: '+234 803 000 0201',
    summary: 'VAT on exported services.',
    consent,
    ipHash: 'a'.repeat(64),
    lawyer: new mongoose.Types.ObjectId(),
    startsAt: new Date('2026-12-01T09:00:00Z'),
    endsAt: new Date('2026-12-01T09:30:00Z'),
    durationMinutes: 30,
    mode: 'teams',
  });
  await Message.create({
    reference: 'MSG-AAA111',
    fullName: 'Chiamaka Obi',
    email: EMAIL,
    phone: '08030000201',
    subject: 'VAT on exported services',
    message: 'Do we charge VAT on services we export?',
    consent,
    ipHash: 'a'.repeat(64),
  });
  await NewsletterSubscriber.create({ email: EMAIL, consent, ipHash: 'a'.repeat(64) });
}

const admin = (method: 'get' | 'post' | 'put', path: string): request.Test =>
  request(app)[method](`/api/v1/admin${path}`).set('Authorization', auth());

describe('privacy and data', () => {
  it('shows and changes the retention periods, with the consent log', async () => {
    await seedPerson();

    const read = await admin('get', '/privacy');
    expect(read.status).toBe(200);
    expectToMatchContract(read, 'get', '/api/v1/admin/privacy');
    expect(read.body.data.consentLog).toEqual({ days: 30, bookings: 1, subscribers: 1 });

    const saved = await admin('put', '/privacy/retention').send({
      bookingsNotEngagedDays: 730,
      messagesDays: 365,
    });
    expect(saved.status).toBe(200);
    expectToMatchContract(saved, 'put', '/api/v1/admin/privacy/retention');
    expect(saved.body.data.retention.messagesDays).toBe(365);

    const bad = await admin('put', '/privacy/retention').send({ bookingsNotEngagedDays: 1 });
    expect(bad.status).toBe(400);
  });

  it('finds one person by email or by phone, and audits counts only', async () => {
    await seedPerson();

    const byEmail = await admin('post', '/privacy/search').send({
      query: 'Chiamaka.Obi@example.com',
    });
    expect(byEmail.status, JSON.stringify(byEmail.body)).toBe(200);
    expectToMatchContract(byEmail, 'post', '/api/v1/admin/privacy/search');
    expect(byEmail.body.data.total).toBe(3);
    expect(byEmail.body.data.consentLog).toHaveLength(2);

    // Spacing and the +234 prefix do not matter; subscribers hold no phone.
    const byPhone = await admin('post', '/privacy/search').send({ query: '+2348030000201' });
    expect(byPhone.body.data.bookings).toHaveLength(1);
    expect(byPhone.body.data.messages).toHaveLength(1);
    expect(byPhone.body.data.subscribers).toHaveLength(0);

    const audit = await AuditLog.findOne({ action: 'privacy.search' }).lean();
    expect(JSON.stringify(audit)).not.toContain('chiamaka');

    expect((await admin('post', '/privacy/search').send({ query: 'nobody' })).status).toBe(400);
  });

  it('exports a copy as CSV without our own fields, and logs the request', async () => {
    await seedPerson();

    const res = await admin('post', '/privacy/export').send({ query: EMAIL });

    expect(res.status).toBe(200);
    expectToMatchContract(res, 'post', '/api/v1/admin/privacy/export');
    expect(res.headers['content-type']).toMatch(/^text\/csv/);
    expect(res.headers['content-disposition']).toMatch(
      /attachment; filename="personal-data-\d{4}-\d{2}-\d{2}\.csv"/
    );
    const lines = res.text.trimEnd().split('\r\n');
    expect(lines[0]).toBe('source,record,field,value');
    expect(lines).toContain('messages,MSG-AAA111,message,Do we charge VAT on services we export?');
    expect(lines.some((line) => line.startsWith('subscribers,'))).toBe(true);
    expect(res.text).not.toContain('ipHash');
    expect(await PrivacyRequest.countDocuments({ kind: 'export' })).toBe(1);
  });

  it('erases everything, keeping the booking as "Erased client" and a note with no personal data', async () => {
    await seedPerson();

    const res = await admin('post', '/privacy/erase').send({ query: EMAIL });

    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expectToMatchContract(res, 'post', '/api/v1/admin/privacy/erase');
    expect(res.body.data.records).toEqual({
      bookings: 1,
      messages: 1,
      enquiries: 0,
      subscribers: 1,
    });

    expect(await Message.countDocuments()).toBe(0);
    expect(await NewsletterSubscriber.countDocuments()).toBe(0);
    const booking = await Booking.findOne().lean();
    expect(booking).toMatchObject({ fullName: 'Erased client', phone: null });
    expect(booking?.startsAt.toISOString()).toBe('2026-12-01T09:00:00.000Z');
    expect(JSON.stringify(booking)).not.toMatch(/chiamaka|VAT/i);

    const logged = await PrivacyRequest.findOne({ kind: 'erasure' }).lean();
    expect(logged?.emailHash).toBeNull();
    expect(JSON.stringify(logged)).not.toMatch(/chiamaka|0201/i);

    // Found nowhere afterwards.
    const again = await admin('post', '/privacy/search').send({ query: EMAIL });
    expect(again.body.data.total).toBe(0);

    const log = await admin('get', '/privacy/requests');
    expect(log.status).toBe(200);
    expectToMatchContract(log, 'get', '/api/v1/admin/privacy/requests');
    expect(log.body.data[0].kind).toBe('erasure');
  });

  it('deletes old messages and old bookings never engaged, keeping engaged ones', async () => {
    await seedPerson();
    const old = new Date(Date.now() - 800 * DAY);
    await Message.collection.updateMany({}, { $set: { createdAt: old } });
    await Booking.collection.updateMany({}, { $set: { createdAt: old } });
    await Booking.create({
      ...(await Booking.findOne().lean()),
      _id: new mongoose.Types.ObjectId(),
      reference: 'BKG-BBB222',
      status: 'engaged',
      startsAt: new Date('2026-12-02T09:00:00Z'),
      endsAt: new Date('2026-12-02T09:30:00Z'),
      createdAt: old,
    });

    expect(await applyRetention()).toEqual({ messages: 1, bookings: 1 });
    expect((await Booking.find().lean()).map((booking) => booking.reference)).toEqual([
      'BKG-BBB222',
    ]);
  });
});

describe('the test mailbox', () => {
  it('lists the invite and reset links the log mailer would have sent', async () => {
    const link = 'http://localhost:3001/set-password?token=abc123';
    await logMailer.send({
      to: 'new.user@example.com',
      subject: 'Invitation',
      text: `Set it: ${link}`,
    });

    const res = await admin('get', '/test-mailbox');

    expect(res.status).toBe(200);
    expectToMatchContract(res, 'get', '/api/v1/admin/test-mailbox');
    expect(res.body.data[0]).toMatchObject({ to: 'new.user@example.com', link });
  });
});

describe('export and integrations', () => {
  it('downloads all content without personal data', async () => {
    await seedPerson();

    const res = await admin('get', '/export');

    expect(res.status).toBe(200);
    expectToMatchContract(res, 'get', '/api/v1/admin/export');
    expect(res.headers['content-disposition']).toMatch(/attachment; filename="site-content-/);
    expect(res.body.pages.length).toBeGreaterThan(0);
    expect(res.body.bookings).toBeUndefined();
    expect(JSON.stringify(res.body)).not.toContain(EMAIL);
  });

  it('lists the integrations', async () => {
    const res = await admin('get', '/integrations');

    expect(res.status).toBe(200);
    expectToMatchContract(res, 'get', '/api/v1/admin/integrations');
    expect(res.body.data.map((item: { key: string }) => item.key)).toEqual([
      'cloudinary',
      'email_platform',
      'microsoft_365',
      'analytics',
    ]);
  });
});
