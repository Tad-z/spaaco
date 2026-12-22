import mongoose, { Types } from 'mongoose';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { buildTestApp } from '../../support/build-app.js';
import { setupTestDb } from '../../support/setup-db.js';
import { expectToMatchContract } from '../../support/contract.js';
import { createTestUser } from '../../support/auth.js';
import { readFixture } from '../../support/fixtures.js';
import { Notification, Office, Settings } from '../../../src/models/index.js';
import { notify } from '../../../src/services/notification.service.js';
import { setMailer } from '../../../src/services/notify.service.js';
import type { SentMail } from '../../../src/interfaces/integrations/mailer.interface.js';
import type { IUser } from '../../../src/interfaces/user.interface.js';

/**
 * The bell, "Notify me about", and routing by office (ADR-081). Role
 * enforcement lives in roles.test.ts.
 */

setupTestDb();

const app = buildTestApp();
const sent: SentMail[] = [];

let me: { user: IUser; token: string };

beforeAll(async () => {
  await Promise.all(mongoose.modelNames().map((name) => mongoose.model(name).syncIndexes()));
});

beforeEach(async () => {
  me = await createTestUser({ role: 'super_admin', email: 'editor@spaajibade.test' });
  sent.length = 0;
  setMailer({
    name: 'capture',
    send: (mail) => {
      sent.push(mail);
      return Promise.resolve();
    },
  });
});

const auth = (): string => `Bearer ${me.token}`;

const bell = (user: Types.ObjectId, overrides: Record<string, unknown> = {}): Promise<unknown> =>
  Notification.create({
    user,
    type: 'new_message',
    title: 'New message MSG-3TFH8W',
    link: '/messages/665f1a2b3c4d5e6f70819502',
    ...overrides,
  });

describe('the bell', () => {
  it('lists my notifications newest first with the unread count', async () => {
    await bell(me.user._id, { readAt: new Date(), createdAt: new Date('2026-12-01') });
    await bell(me.user._id, { title: 'Newest' });
    await bell(new Types.ObjectId(), { title: 'Someone else’s' });

    const res = await request(app).get('/api/v1/admin/notifications').set('Authorization', auth());

    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expectToMatchContract(res, 'get', '/api/v1/admin/notifications');
    expect(res.body.data.map((item: { title: string }) => item.title)).toEqual([
      'Newest',
      'New message MSG-3TFH8W',
    ]);
    expect(res.body.meta).toMatchObject({ total: 2, unreadCount: 1 });
  });

  it('refuses an out-of-range page size', async () => {
    const res = await request(app)
      .get('/api/v1/admin/notifications?pageSize=0')
      .set('Authorization', auth());

    expect(res.status).toBe(400);
  });

  it('marks one read, and treats another user’s as not found', async () => {
    const mine = (await bell(me.user._id)) as { _id: Types.ObjectId };
    const theirs = (await bell(new Types.ObjectId())) as { _id: Types.ObjectId };

    const res = await request(app)
      .post(`/api/v1/admin/notifications/${mine._id.toHexString()}/read`)
      .set('Authorization', auth());
    expect(res.status).toBe(200);
    expectToMatchContract(res, 'post', '/api/v1/admin/notifications/{id}/read');
    expect(res.body.data.readAt).not.toBeNull();

    const other = await request(app)
      .post(`/api/v1/admin/notifications/${theirs._id.toHexString()}/read`)
      .set('Authorization', auth());
    expect(other.status).toBe(404);
    expect((await Notification.findById(theirs._id).lean())?.readAt).toBeNull();
  });

  it('marks everything of mine read at once', async () => {
    await bell(me.user._id);
    await bell(me.user._id);

    const res = await request(app)
      .post('/api/v1/admin/notifications/read-all')
      .set('Authorization', auth());

    expect(res.status).toBe(200);
    expectToMatchContract(res, 'post', '/api/v1/admin/notifications/read-all');
    expect(res.body.data.updated).toBe(2);
  });
});

describe('my notification preferences', () => {
  it('starts with all four on, and saves what I choose', async () => {
    const initial = await request(app)
      .get('/api/v1/admin/me/notification-preferences')
      .set('Authorization', auth());
    expect(initial.status).toBe(200);
    expectToMatchContract(initial, 'get', '/api/v1/admin/me/notification-preferences');
    expect(initial.body.data).toEqual({
      new_booking: true,
      review_requested: true,
      comment_mention: true,
      upload_failed: true,
    });

    const res = await request(app)
      .put('/api/v1/admin/me/notification-preferences')
      .set('Authorization', auth())
      .send({ ...initial.body.data, comment_mention: false });

    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expectToMatchContract(res, 'put', '/api/v1/admin/me/notification-preferences');
    expect(res.body.data.comment_mention).toBe(false);
  });

  it('refuses a kind My account does not offer', async () => {
    const res = await request(app)
      .put('/api/v1/admin/me/notification-preferences')
      .set('Authorization', auth())
      .send({
        new_booking: true,
        review_requested: true,
        comment_mention: true,
        upload_failed: true,
        new_message: false,
      });

    expect(res.status).toBe(400);
  });
});

/** The live settings, with routing for one office. */
async function seedSettings(notifications: Record<string, unknown>): Promise<void> {
  const fixture = readFixture('admin.settings.json') as { data: Record<string, unknown> };
  const { id, revision, draftState, _expanded, notifications: _unused, ...rest } = fixture.data;
  await Settings.create({ key: 'site', ...rest, notifications });
}

const route = (users: Types.ObjectId[], emails: string[]): Record<string, unknown> => ({
  users,
  emails,
  channels: { email: true, bell: true, sms: true },
});

describe('routing by office', () => {
  it('tells the people and inboxes set for the booking’s office, unless they turned it off', async () => {
    const lagos = await Office.create({ name: 'Lagos', address: 'Onikan', hours: '8–4' });
    const abuja = await Office.create({ name: 'Abuja', address: 'Maitama', hours: '8–4' });
    const intake = await createTestUser({
      role: 'business_dev',
      email: 'intake@spaajibade.test',
    });
    const quiet = await createTestUser({ role: 'business_dev', email: 'quiet@spaajibade.test' });
    await mongoose
      .model('User')
      .updateOne({ _id: quiet.user._id }, { 'notificationPreferences.new_booking': false });
    await seedSettings({
      bookingsByOffice: [
        {
          office: lagos._id,
          ...route([me.user._id, quiet.user._id], ['lagosoffice@spaajibade.test']),
        },
      ],
      messages: route([], []),
      reviews: route([], []),
      unansweredAi: route([], []),
    });

    await notify('new_booking', {
      reference: 'ENQ-7KQ2MD',
      enquiryId: new Types.ObjectId(),
      officeId: lagos._id,
    });

    // Quiet turned new bookings off, so hears nothing.
    const told = await Notification.find({ type: 'new_booking' }).lean();
    expect(told.map((item) => String(item.user))).toEqual([String(me.user._id)]);
    expect(told[0]?.body).toBe('Lagos office');
    expect(sent.map((mail) => mail.to).sort()).toEqual([
      'editor@spaajibade.test',
      'lagosoffice@spaajibade.test',
    ]);

    // An office nobody is set for falls back to Intake, so nothing is missed.
    sent.length = 0;
    await notify('new_booking', {
      reference: 'ENQ-2ABCDE',
      enquiryId: new Types.ObjectId(),
      officeId: abuja._id,
    });
    expect(await Notification.countDocuments({ user: intake.user._id })).toBe(1);
    expect(sent.map((mail) => mail.to)).toEqual(['intake@spaajibade.test']);
  });
});

describe('PUT /api/v1/admin/settings/notifications', () => {
  it('saves the routing live at once, without touching the settings draft', async () => {
    const lagos = await Office.create({ name: 'Lagos', address: 'Onikan', hours: '8–4' });
    const empty = route([], []);
    await seedSettings({
      bookingsByOffice: [],
      messages: empty,
      reviews: empty,
      unansweredAi: empty,
    });

    const res = await request(app)
      .put('/api/v1/admin/settings/notifications')
      .set('Authorization', auth())
      .send({
        bookingsByOffice: [{ office: lagos._id.toHexString(), ...route([me.user._id], []) }],
        messages: empty,
        reviews: empty,
        unansweredAi: empty,
      });

    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expectToMatchContract(res, 'put', '/api/v1/admin/settings/notifications');
    const live = await Settings.findOne({ key: 'site' }).lean();
    expect(live?.notifications?.bookingsByOffice).toHaveLength(1);

    const read = await request(app)
      .get('/api/v1/admin/settings/notifications')
      .set('Authorization', auth());
    expectToMatchContract(read, 'get', '/api/v1/admin/settings/notifications');
    expect(read.body.data.bookingsByOffice).toHaveLength(1);
    const settings = await request(app).get('/api/v1/admin/settings').set('Authorization', auth());
    expect(settings.body.data.draftState.hasDraft).toBe(false);
  });

  it('refuses an office listed twice', async () => {
    const office = new Types.ObjectId().toHexString();
    const empty = route([], []);
    const res = await request(app)
      .put('/api/v1/admin/settings/notifications')
      .set('Authorization', auth())
      .send({
        bookingsByOffice: [
          { office, ...empty },
          { office, ...empty },
        ],
        messages: empty,
        reviews: empty,
        unansweredAi: empty,
      });

    expect(res.status).toBe(400);
  });
});
