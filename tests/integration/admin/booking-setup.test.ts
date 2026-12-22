import mongoose from 'mongoose';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { buildTestApp } from '../../support/build-app.js';
import { setupTestDb } from '../../support/setup-db.js';
import { expectToMatchContract } from '../../support/contract.js';
import { createTestUser } from '../../support/auth.js';
import { makePersonDoc } from '../../support/factories.js';
import { Booking, BookingLawyer, Person } from '../../../src/models/index.js';
import { readFixture } from '../../support/fixtures.js';

/**
 * Booking settings, lawyers' hours and time off (K6–K9; ADR-111). Role
 * enforcement lives in roles.test.ts.
 */

setupTestDb();

const app = buildTestApp();

let token = '';
let personId = '';

beforeAll(async () => {
  await Promise.all(mongoose.modelNames().map((name) => mongoose.model(name).syncIndexes()));
});

beforeEach(async () => {
  token = (await createTestUser({ role: 'business_dev' })).token;
  personId = (
    await Person.create(makePersonDoc({ slug: 'john-onyido', status: 'published' }))
  )._id.toString();
});

const lawyerBody = {
  office: null,
  meetingModes: ['teams', 'in_person'],
  weeklyHours: [{ day: 'mon', start: '10:00', end: '16:00' }],
};

const api = (method: 'get' | 'post' | 'put' | 'delete', path: string): request.Test =>
  request(app)[method](`/api/v1/admin${path}`).set('Authorization', `Bearer ${token}`);

describe('booking settings', () => {
  it('answers the defaults until saved, and saves a whole new set', async () => {
    const initial = await api('get', '/booking-settings');
    expect(initial.status).toBe(200);
    expectToMatchContract(initial, 'get', '/api/v1/admin/booking-settings');
    expect(initial.body.data.meetingMinutes).toBe(30);

    const body = (readFixture('admin.booking-settings.json') as { data: Record<string, unknown> })
      .data;
    const saved = await api('put', '/booking-settings').send({ ...body, meetingMinutes: 45 });

    expect(saved.status).toBe(200);
    expectToMatchContract(saved, 'put', '/api/v1/admin/booking-settings');
    expect((await api('get', '/booking-settings')).body.data).toEqual({
      ...body,
      meetingMinutes: 45,
    });
  });

  it('refuses a meeting length the design does not offer', async () => {
    const body = (readFixture('admin.booking-settings.json') as { data: Record<string, unknown> })
      .data;
    const res = await api('put', '/booking-settings').send({ ...body, meetingMinutes: 20 });

    expect(res.status).toBe(400);
  });
});

describe('bookable lawyers', () => {
  it('adds someone from Our People, once', async () => {
    const res = await api('post', '/booking-lawyers').send({ ...lawyerBody, person: personId });

    expect(res.status).toBe(201);
    expectToMatchContract(res, 'post', '/api/v1/admin/booking-lawyers');
    expect(res.body.data).toMatchObject({ bookable: true, person: { id: personId } });

    const again = await api('post', '/booking-lawyers').send({ ...lawyerBody, person: personId });
    expect(again.status).toBe(409);

    const list = await api('get', '/booking-lawyers');
    expectToMatchContract(list, 'get', '/api/v1/admin/booking-lawyers');
    expect(list.body.data).toHaveLength(1);
  });

  it('refuses hours that end before they start', async () => {
    const res = await api('post', '/booking-lawyers').send({
      ...lawyerBody,
      person: personId,
      weeklyHours: [{ day: 'mon', start: '16:00', end: '10:00' }],
    });

    expect(res.status).toBe(400);
  });

  it('changes hours, and 404s an unknown lawyer', async () => {
    const lawyer = await BookingLawyer.create({ ...lawyerBody, person: personId });

    const res = await api('put', `/booking-lawyers/${lawyer._id.toString()}`).send({
      ...lawyerBody,
      bookable: false,
    });
    expect(res.status).toBe(200);
    expectToMatchContract(res, 'put', '/api/v1/admin/booking-lawyers/{id}');
    expect(res.body.data.bookable).toBe(false);

    const missing = await api('put', '/booking-lawyers/665f1a2b3c4d5e6f70819293').send(lawyerBody);
    expect(missing.status).toBe(404);
  });
});

describe('time off', () => {
  it('lists the bookings it affects', async () => {
    const lawyer = await BookingLawyer.create({ ...lawyerBody, person: personId });
    await Booking.create({
      reference: 'BKG-AAAAAA',
      fullName: 'Kunle Ajayi',
      email: 'kunle@example.com',
      summary: 'Data protection compliance for our payments app before launch.',
      consent: { given: true, textVersion: '2026-01', at: new Date() },
      ipHash: 'a'.repeat(64),
      lawyer: lawyer._id,
      startsAt: new Date('2026-12-15T14:00:00.000Z'),
      endsAt: new Date('2026-12-15T14:30:00.000Z'),
      durationMinutes: 30,
      mode: 'teams',
    });

    const res = await api('post', `/booking-lawyers/${lawyer._id.toString()}/time-off`).send({
      from: '2026-12-14',
      to: '2026-12-18',
      type: 'leave',
    });

    expect(res.status).toBe(201);
    expectToMatchContract(res, 'post', '/api/v1/admin/booking-lawyers/{id}/time-off');
    expect(res.body.meta.affected.map((b: { reference: string }) => b.reference)).toEqual([
      'BKG-AAAAAA',
    ]);

    expect(res.body.data.timeOff).toHaveLength(1);
  });
});
