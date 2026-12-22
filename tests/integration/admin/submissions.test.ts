import mongoose from 'mongoose';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { buildTestApp } from '../../support/build-app.js';
import { setupTestDb } from '../../support/setup-db.js';
import { expectToMatchContract } from '../../support/contract.js';
import { createTestUser } from '../../support/auth.js';
import { runSeed } from '../../../scripts/seed.js';
import {
  Application,
  AuditLog,
  Enquiry,
  Job,
  Message,
  Office,
  PracticeArea,
} from '../../../src/models/index.js';
import { captureLogs } from '../../support/logs.js';
import { setMailer } from '../../../src/services/notify.service.js';
import type { SentMail } from '../../../src/interfaces/integrations/mailer.interface.js';

/**
 * Reading submissions in the dashboard.
 *
 * The separation here is the point: enquiries and messages belong to business
 * development, applications and CVs to HR, and neither can see the other's.
 * Every read of a single record is audit-logged, because these are the only
 * endpoints in the API that disclose a named person's details.
 */

setupTestDb();

const app = buildTestApp();

const tokens: Record<string, string> = {};

beforeAll(async () => {
  await Promise.all(mongoose.modelNames().map((name) => mongoose.model(name).syncIndexes()));
});

const consent = { given: true as const, textVersion: '2026-01', at: new Date() };

let enquiryId = '';
let messageId = '';
let applicationId = '';

beforeEach(async () => {
  await runSeed();

  for (const role of ['super_admin', 'business_dev', 'hr'] as const) {
    tokens[role] = (await createTestUser({ role: role })).token;
  }
  // Someone picked for the inbox only (ADR-148).
  tokens.inbox = (
    await createTestUser({ role: 'business_dev', permissions: ['bookings_messages'] })
  ).token;

  const [area, office, job] = await Promise.all([
    PracticeArea.findOne({ slug: 'tax' }).lean(),
    Office.findOne({ slug: 'lagos' }).lean(),
    Job.findOne({ status: 'published' }).lean(),
  ]);

  const enquiry = await Enquiry.create({
    reference: 'ENQ-AAA111',
    fullName: 'Adaeze Nwosu',
    email: 'adaeze.nwosu@example.com',
    phone: '+2348030000000',
    organization: 'Meridian Capital Partners',
    practiceArea: area?._id,
    preferredOffice: office?._id,
    summary: 'We are preparing a bond issuance and need counsel on the filing timetable.',
    consent,
    ipHash: 'a'.repeat(64),
  });
  enquiryId = enquiry._id.toString();

  const message = await Message.create({
    reference: 'MSG-BBB222',
    fullName: 'Ibrahim Danladi',
    email: 'ibrahim.danladi@example.com',
    subject: 'Question about an existing matter',
    message: 'Could someone confirm who is handling our trademark renewal?',
    consent,
    ipHash: 'b'.repeat(64),
  });
  messageId = message._id.toString();

  const application = await Application.create({
    reference: 'APP-CCC333',
    job: job?._id,
    fullName: 'Temitope Bakare',
    email: 'temitope.bakare@example.com',
    phone: '+2348050000000',
    coverNote: 'I am completing my third year in corporate practice.',
    cv: {
      storageKey: 'cv/11111111-2222-3333-4444-555555555555.pdf',
      originalName: 'temitope-bakare-cv.pdf',
      mimeType: 'application/pdf',
      bytes: 184_320,
      scanStatus: 'clean',
    },
    consent,
    ipHash: 'c'.repeat(64),
  });
  applicationId = application._id.toString();
});

const as = (role: string): string => `Bearer ${tokens[role] ?? ''}`;

describe('enquiries', () => {
  it('lists them for business development', async () => {
    const res = await request(app)
      .get('/api/v1/admin/enquiries')
      .set('Authorization', as('business_dev'));

    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expectToMatchContract(res, 'get', '/api/v1/admin/enquiries');

    expect(res.body.data[0].reference).toBe('ENQ-AAA111');
    expect(res.body.meta.total).toBe(1);
  });

  it('never returns the ipHash or the user agent', async () => {
    const res = await request(app)
      .get('/api/v1/admin/enquiries')
      .set('Authorization', as('super_admin'));

    // Kept for abuse investigation, of no use to a person reading the enquiry.
    expect(JSON.stringify(res.body)).not.toContain('aaaaaaaa');
    expect(res.body.data[0].ipHash).toBeUndefined();
  });

  it('filters by status', async () => {
    const res = await request(app)
      .get('/api/v1/admin/enquiries?status=closed')
      .set('Authorization', as('super_admin'));

    expect(res.body.meta.total).toBe(0);
  });

  it('shows one, with the practice area and office resolved', async () => {
    const res = await request(app)
      .get(`/api/v1/admin/enquiries/${enquiryId}`)
      .set('Authorization', as('super_admin'));

    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expectToMatchContract(res, 'get', '/api/v1/admin/enquiries/{id}');

    expect(res.body.data.practiceArea.slug).toBe('tax');
    expect(res.body.data.preferredOffice.name).toBe('Lagos');
    expect(res.body.data.consent.textVersion).toBe('2026-01');
  });

  it('returns 404 for one that is not there', async () => {
    const res = await request(app)
      .get('/api/v1/admin/enquiries/665f1a2b3c4d5e6f70819293')
      .set('Authorization', as('super_admin'));

    expect(res.status).toBe(404);
  });

  it('records an audit entry for reading one', async () => {
    await request(app)
      .get(`/api/v1/admin/enquiries/${enquiryId}`)
      .set('Authorization', as('super_admin'));

    const entry = await AuditLog.findOne({ action: 'enquiry.view' }).lean();
    expect(entry?.entityId?.toString()).toBe(enquiryId);
    expect(entry?.actor).toBeTruthy();
    // The trail says who read which record, never what it said.
    expect(JSON.stringify(entry?.meta)).not.toContain('Adaeze');
  });

  it('audits the list too, since its rows carry the same personal data', async () => {
    // A list of a hundred enquiries discloses a hundred names, addresses and
    // matter summaries. Auditing the detail view and not this one would make
    // "who read this?" answerable for one record and not for a page of them.
    await request(app).get('/api/v1/admin/enquiries').set('Authorization', as('super_admin'));

    const entry = await AuditLog.findOne({ action: 'enquiry.list' }).lean();

    expect(entry?.actor).toBeTruthy();
    expect(entry?.meta).toMatchObject({ page: 1, returned: 1 });
    expect(JSON.stringify(entry?.meta)).not.toContain('Adaeze');
  });

  it('updates the status and who is handling it', async () => {
    const assignee = await createTestUser({ role: 'business_dev', email: 'bd@spaajibade.test' });

    const res = await request(app)
      .patch(`/api/v1/admin/enquiries/${enquiryId}`)
      .set('Authorization', as('super_admin'))
      .send({ status: 'in_review', assignedTo: assignee.user._id.toString() });

    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expectToMatchContract(res, 'patch', '/api/v1/admin/enquiries/{id}');

    expect(res.body.data.status).toBe('in_review');
    expect(res.body.data.assignedTo.id).toBe(assignee.user._id.toString());
  });

  it('refuses to edit anything the submitter wrote', async () => {
    const res = await request(app)
      .patch(`/api/v1/admin/enquiries/${enquiryId}`)
      .set('Authorization', as('super_admin'))
      .send({ summary: 'Rewritten by the firm.' });

    // A submission is a record of what was sent, not a working document.
    expect(res.status).toBe(400);
  });

  it('refuses an empty patch', async () => {
    const res = await request(app)
      .patch(`/api/v1/admin/enquiries/${enquiryId}`)
      .set('Authorization', as('super_admin'))
      .send({});

    expect(res.status).toBe(400);
  });
});

describe('messages', () => {
  it('lists them for business development', async () => {
    const res = await request(app)
      .get('/api/v1/admin/messages')
      .set('Authorization', as('business_dev'));

    expect(res.status).toBe(200);
    expectToMatchContract(res, 'get', '/api/v1/admin/messages');
    expect(res.body.data[0].reference).toBe('MSG-BBB222');
  });

  it('shows one and audits the read', async () => {
    const res = await request(app)
      .get(`/api/v1/admin/messages/${messageId}`)
      .set('Authorization', as('super_admin'));

    expect(res.status).toBe(200);
    expectToMatchContract(res, 'get', '/api/v1/admin/messages/{id}');
    expect(await AuditLog.countDocuments({ action: 'message.view' })).toBe(1);
  });

  it('marks one handled', async () => {
    const res = await request(app)
      .patch(`/api/v1/admin/messages/${messageId}`)
      .set('Authorization', as('super_admin'))
      .send({ status: 'handled' });

    expect(res.status).toBe(200);
    expectToMatchContract(res, 'patch', '/api/v1/admin/messages/{id}');
    expect(res.body.data.status).toBe('handled');
  });

  it('searches, filters by status and counts the new ones', async () => {
    const found = await request(app)
      .get('/api/v1/admin/messages?q=trademark&status=new')
      .set('Authorization', as('business_dev'));
    expect(found.body.data).toHaveLength(1);
    expect(found.body.meta.newCount).toBe(1);

    const none = await request(app)
      .get('/api/v1/admin/messages?q=probate')
      .set('Authorization', as('business_dev'));
    expect(none.body.data).toHaveLength(0);

    const entry = await AuditLog.findOne({ action: 'message.list' }).sort({ _id: -1 }).lean();
    expect(entry?.meta).toMatchObject({ searched: true });
    expect(JSON.stringify(entry?.meta)).not.toContain('probate');
  });
});

describe('replying to and forwarding a message', () => {
  const sent: SentMail[] = [];

  beforeEach(() => {
    sent.length = 0;
    setMailer({
      name: 'test',
      send: (mail: SentMail) => {
        sent.push(mail);
        return Promise.resolve();
      },
    });
  });

  const post = (path: string, body: object): request.Test =>
    request(app)
      .post(`/api/v1/admin/messages/${path}`)
      .set('Authorization', as('business_dev'))
      .send(body);

  it('emails the reply from the office address and keeps it on the message', async () => {
    await Office.updateOne({ slug: 'lagos' }, { $set: { email: 'lagosoffice@spaajibade.com' } });
    const lagos = await Office.findOne({ slug: 'lagos' }).lean();
    await Message.updateOne({ _id: messageId }, { $set: { office: lagos?._id } });

    const res = await post(`${messageId}/reply`, { text: 'Dear Ibrahim, our IP team has it.' });

    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expectToMatchContract(res, 'post', '/api/v1/admin/messages/{id}/reply');
    expect(res.body.data.status).toBe('replied');
    expect(res.body.data.replies[0]).toMatchObject({
      text: 'Dear Ibrahim, our IP team has it.',
      from: 'lagosoffice@spaajibade.com',
    });
    expect(sent).toHaveLength(1);
    expect(sent[0]?.to).toBe('ibrahim.danladi@example.com');
    expect(sent[0]?.from).toContain('<lagosoffice@spaajibade.com>');
  });

  it('keeps nothing when the reply cannot be sent', async () => {
    setMailer({ name: 'down', send: () => Promise.reject(new Error('provider down')) });

    const res = await post(`${messageId}/reply`, { text: 'Dear Ibrahim.' });

    expect(res.status).toBe(500);
    const stored = await Message.findById(messageId).lean();
    expect(stored?.replies).toHaveLength(0);
    expect(stored?.status).toBe('new');
  });

  it('refuses an empty reply, and a reply to no message', async () => {
    expect((await post(`${messageId}/reply`, { text: '' })).status).toBe(400);
    expect(
      (await post(`${new mongoose.Types.ObjectId().toString()}/reply`, { text: 'Hi' })).status
    ).toBe(404);
  });

  it('forwards to an office with a note, telling the office but not what the sender wrote', async () => {
    await Office.updateOne({ slug: 'abuja' }, { $set: { email: 'abujaoffice@spaajibade.com' } });
    const abuja = await Office.findOne({ slug: 'abuja' }).lean();

    const res = await post(`${messageId}/forward`, {
      office: abuja?._id.toString(),
      note: 'Can someone in Abuja pick this up?',
      tellSender: true,
    });

    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expectToMatchContract(res, 'post', '/api/v1/admin/messages/{id}/forward');
    expect(res.body.data).toMatchObject({ status: 'forwarded', office: { slug: 'abuja' } });
    expect(res.body.data.forwards[0]).toMatchObject({
      toldSender: true,
      office: { slug: 'abuja' },
    });

    const toOffice = sent.find((mail) => mail.to === 'abujaoffice@spaajibade.com');
    expect(toOffice?.text).toContain('Can someone in Abuja pick this up?');
    expect(toOffice?.text).not.toContain('trademark');
    expect(toOffice?.text).not.toContain('Ibrahim');
    expect(sent.find((mail) => mail.to === 'ibrahim.danladi@example.com')?.text).toContain('Abuja');
  });

  it('refuses a bad office id and an unknown office', async () => {
    expect((await post(`${messageId}/forward`, { office: 'abuja' })).status).toBe(400);
    const unknown = await post(`${messageId}/forward`, {
      office: new mongoose.Types.ObjectId().toString(),
    });
    expect(unknown.status).toBe(404);
  });
});

describe('applications', () => {
  it('lists them for HR', async () => {
    const res = await request(app).get('/api/v1/admin/applications').set('Authorization', as('hr'));

    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expectToMatchContract(res, 'get', '/api/v1/admin/applications');

    expect(res.body.data[0].reference).toBe('APP-CCC333');
    expect(res.body.data[0].job.title).toBeTruthy();
  });

  it('never returns the CV storage key, which is the only way to the file', async () => {
    const res = await request(app)
      .get(`/api/v1/admin/applications/${applicationId}`)
      .set('Authorization', as('hr'));

    expect(res.status).toBe(200);
    expectToMatchContract(res, 'get', '/api/v1/admin/applications/{id}');

    expect(JSON.stringify(res.body)).not.toContain('11111111-2222');
    expect(res.body.data.cv).toEqual({
      originalName: 'temitope-bakare-cv.pdf',
      mimeType: 'application/pdf',
      bytes: 184_320,
      scanStatus: 'clean',
    });
  });

  it('filters by vacancy', async () => {
    const other = await Job.findOne({ slug: { $exists: true } })
      .sort({ _id: -1 })
      .lean();

    const res = await request(app)
      .get(`/api/v1/admin/applications?job=${other?._id.toString() ?? ''}`)
      .set('Authorization', as('hr'));

    expect(res.status).toBe(200);
    expect(res.body.meta.total).toBeLessThanOrEqual(1);
  });

  it('moves one through the hiring stages', async () => {
    const res = await request(app)
      .patch(`/api/v1/admin/applications/${applicationId}`)
      .set('Authorization', as('hr'))
      .send({ status: 'shortlisted' });

    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expectToMatchContract(res, 'patch', '/api/v1/admin/applications/{id}');
    expect(res.body.data.status).toBe('shortlisted');
  });

  it('survives its vacancy being deleted', async () => {
    await Job.deleteMany({});

    const res = await request(app)
      .get(`/api/v1/admin/applications/${applicationId}`)
      .set('Authorization', as('hr'));

    // Losing the application would be worse than showing it without its job.
    expect(res.status).toBe(200);
    expect(res.body.data.job).toBeNull();
  });
});

describe('the CV link', () => {
  it('is short-lived, and every issue is audited', async () => {
    const res = await request(app)
      .get(`/api/v1/admin/applications/${applicationId}/cv`)
      .set('Authorization', as('hr'));

    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expectToMatchContract(res, 'get', '/api/v1/admin/applications/{id}/cv');

    const expiresIn = new Date(res.body.data.expiresAt).getTime() - Date.now();
    expect(expiresIn).toBeGreaterThan(0);
    expect(expiresIn).toBeLessThanOrEqual(5 * 60 * 1000 + 1000);

    expect(res.body.data.filename).toBe('temitope-bakare-cv.pdf');

    const entry = await AuditLog.findOne({ action: 'application.cv.view' }).lean();
    expect(entry?.entityId?.toString()).toBe(applicationId);
    expect(entry?.actor).toBeTruthy();
  });

  it('refuses a CV that has not passed the scan', async () => {
    await Application.updateOne({ _id: applicationId }, { 'cv.scanStatus': 'pending' });

    const res = await request(app)
      .get(`/api/v1/admin/applications/${applicationId}/cv`)
      .set('Authorization', as('hr'));

    expect(res.status).toBe(409);
    expect(await AuditLog.countDocuments({ action: 'application.cv.view' })).toBe(0);
  });

  it('refuses an infected one outright', async () => {
    await Application.updateOne({ _id: applicationId }, { 'cv.scanStatus': 'infected' });

    const res = await request(app)
      .get(`/api/v1/admin/applications/${applicationId}/cv`)
      .set('Authorization', as('hr'));

    expect(res.status).toBe(409);
  });
});

describe('who can see what', () => {
  // The role matrix itself is proved once, for every admin route, in
  // roles.test.ts (ADR-029). What belongs here is only what that table cannot
  // say: that a refused read leaves no trace suggesting it happened.
  it('writes no audit entry for a read that was refused', async () => {
    await request(app)
      .get(`/api/v1/admin/applications/${applicationId}`)
      .set('Authorization', as('inbox'));

    expect(await AuditLog.countDocuments({ action: 'application.view' })).toBe(0);
  });
});

describe('logging', () => {
  it('keeps personal data out of the log while reading a submission', async () => {
    const logs = captureLogs();

    await request(app)
      .get(`/api/v1/admin/enquiries/${enquiryId}`)
      .set('Authorization', as('super_admin'));

    const written = logs.release();

    for (const secret of ['Adaeze', 'adaeze.nwosu@example.com', 'bond issuance']) {
      expect(written, `the log leaked ${secret}`).not.toContain(secret);
    }
  });
});
