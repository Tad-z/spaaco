import mongoose from 'mongoose';
import type { Types } from 'mongoose';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { buildTestApp } from '../../support/build-app.js';
import { setupTestDb } from '../../support/setup-db.js';
import { expectToMatchContract } from '../../support/contract.js';
import { createTestUser } from '../../support/auth.js';
import { makePersonDoc } from '../../support/factories.js';
import { Booking, BookingLawyer, Person } from '../../../src/models/index.js';
import { addDays, lagosDate } from '../../../src/helpers/booking-slots.helper.js';
import { setMailer } from '../../../src/services/notify.service.js';
import type { SentMail } from '../../../src/interfaces/integrations/mailer.interface.js';

/**
 * The bookings inbox and calendar (B1–B8; ADR-112). Role enforcement lives in
 * roles.test.ts, and the slot rules in the helper's unit tests.
 */

setupTestDb();

const app = buildTestApp();

/** Ten days out, 10:00 Lagos. Every lawyer works 10:00–12:00 every day. */
const DAY = addDays(lagosDate(new Date()), 10);
const AT = (time: string): string => `${DAY}T${time}:00.000Z`;
const EVERY_DAY = (['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const).map((day) => ({
  day,
  start: '10:00',
  end: '12:00',
}));

let token = '';
let onyido: Types.ObjectId;
let mayomi: Types.ObjectId;
const sent: SentMail[] = [];

beforeAll(async () => {
  await Promise.all(mongoose.modelNames().map((name) => mongoose.model(name).syncIndexes()));
});

async function lawyer(slug: string, lastName: string): Promise<Types.ObjectId> {
  const person = await Person.create(
    makePersonDoc({ slug, lastName, status: 'published', email: `${slug}@spaajibade.test` })
  );
  return (
    await BookingLawyer.create({
      person: person._id,
      meetingModes: ['teams'],
      weeklyHours: EVERY_DAY,
    })
  )._id;
}

const book = (overrides: Record<string, unknown> = {}): Promise<{ _id: Types.ObjectId }> =>
  Booking.create({
    reference: `BKG-${String(Math.random()).slice(2, 8)}`,
    fullName: 'Kunle Ajayi',
    organization: 'Ajayi Pay',
    email: 'kunle@example.com',
    summary: 'Data protection compliance for our payments app before launch.',
    consent: { given: true, textVersion: '2026-01', at: new Date() },
    ipHash: 'a'.repeat(64),
    lawyer: onyido,
    startsAt: new Date(AT('09:00')),
    endsAt: new Date(AT('09:30')),
    durationMinutes: 30,
    mode: 'teams',
    ...overrides,
  });

beforeEach(async () => {
  token = (await createTestUser({ role: 'business_dev' })).token;
  onyido = await lawyer('john-onyido', 'Onyido');
  mayomi = await lawyer('kolawole-mayomi', 'Mayomi');
  sent.length = 0;
  setMailer({
    name: 'test',
    send: (mail: SentMail) => {
      sent.push(mail);
      return Promise.resolve();
    },
  });
});

const api = (method: 'get' | 'post', path: string): request.Test =>
  request(app)[method](`/api/v1/admin${path}`).set('Authorization', `Bearer ${token}`);

describe('the list, export and calendar', () => {
  it('lists with the new-count badge and searches by lawyer name', async () => {
    await book();
    await book({ lawyer: mayomi, fullName: 'Halima Yusuf', status: 'confirmed' });

    const res = await api('get', '/bookings');
    expect(res.status).toBe(200);
    expectToMatchContract(res, 'get', '/api/v1/admin/bookings');
    expect(res.body.meta).toMatchObject({ total: 2, newCount: 1 });

    const search = await api('get', '/bookings').query({ q: 'mayomi' });
    expect(search.body.data.map((b: { fullName: string }) => b.fullName)).toEqual(['Halima Yusuf']);
  });

  it('refuses an unknown status filter', async () => {
    expect((await api('get', '/bookings').query({ status: 'maybe' })).status).toBe(400);
  });

  it('exports the filtered rows as CSV without the brief', async () => {
    await book();

    const res = await api('get', '/bookings/export');
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('text/csv');
    expect(res.text).toContain('Kunle Ajayi');
    expect(res.text).not.toContain('payments app');
  });

  it('shows a date range with time off', async () => {
    await book();
    await BookingLawyer.updateOne(
      { _id: mayomi },
      { $push: { timeOff: { from: DAY, to: DAY, type: 'court' } } }
    );

    const res = await api('get', '/bookings/calendar').query({ from: DAY, to: addDays(DAY, 6) });
    expect(res.status).toBe(200);
    expectToMatchContract(res, 'get', '/api/v1/admin/bookings/calendar');
    expect(res.body.data.bookings).toHaveLength(1);
    expect(res.body.data.timeOff).toEqual([
      {
        lawyer: { id: mayomi.toString(), displayName: 'Ada Mayomi' },
        from: DAY,
        to: DAY,
        type: 'court',
      },
    ]);
  });
});

describe('one booking', () => {
  it('reads it, and 404s an unknown one', async () => {
    const { _id } = await book();

    const res = await api('get', `/bookings/${_id.toString()}`);
    expect(res.status).toBe(200);
    expectToMatchContract(res, 'get', '/api/v1/admin/bookings/{id}');

    expect((await api('get', '/bookings/665f1a2b3c4d5e6f70819293')).status).toBe(404);
  });

  it('adds an internal note', async () => {
    const { _id } = await book();

    const res = await api('post', `/bookings/${_id.toString()}/notes`).send({
      text: 'Wrote in 2025.',
    });
    expect(res.status).toBe(201);
    expectToMatchContract(res, 'post', '/api/v1/admin/bookings/{id}/notes');
    expect(res.body.data.notes[0]).toMatchObject({ text: 'Wrote in 2025.', byName: 'Test User' });
  });
});

describe('the pipeline', () => {
  it('confirms with the confirmation email and its invitation', async () => {
    const { _id } = await book();

    const res = await api('post', `/bookings/${_id.toString()}/status`).send({
      status: 'confirmed',
    });

    expect(res.status).toBe(200);
    expectToMatchContract(res, 'post', '/api/v1/admin/bookings/{id}/status');
    expect(res.body.data.status).toBe('confirmed');
    expect(res.body.data.history.at(-1).text).toBe('Confirmed by Test User. Client emailed.');

    const mail = sent.find((entry) => entry.to === 'kunle@example.com');
    expect(mail?.subject).toBe('Your meeting with Ada Onyido is confirmed');
    expect(mail?.attachments?.[0]?.content).toContain(`DTSTART:${DAY.replace(/-/g, '')}T090000Z`);
  });

  it('refuses a move the pipeline does not allow', async () => {
    const { _id } = await book();

    const res = await api('post', `/bookings/${_id.toString()}/status`).send({ status: 'engaged' });
    expect(res.status).toBe(409);
  });

  it('needs a note for the partner to put a booking on hold', async () => {
    const { _id } = await book();

    const res = await api('post', `/bookings/${_id.toString()}/status`).send({ status: 'on_hold' });
    expect(res.status).toBe(400);
  });

  it('frees the slot on cancel, and will not reopen once it is taken', async () => {
    const { _id } = await book();
    await api('post', `/bookings/${_id.toString()}/status`).send({
      status: 'cancelled',
      reason: 'Client asked to cancel',
    });
    await book({ reference: 'BKG-SECOND' });

    const res = await api('post', `/bookings/${_id.toString()}/status`).send({ status: 'new' });
    expect(res.status).toBe(409);
  });
});

describe('moving a booking', () => {
  it('reschedules to a free slot, and not onto another booking', async () => {
    const { _id } = await book();
    await book({
      reference: 'BKG-OTHER1',
      startsAt: new Date(AT('10:30')),
      endsAt: new Date(AT('11:00')),
    });

    const slots = await api('get', `/bookings/${_id.toString()}/slots`).query({
      from: DAY,
      to: DAY,
    });
    expectToMatchContract(slots, 'get', '/api/v1/admin/bookings/{id}/slots');
    // Its own 10:00 (Lagos) stays free to it; 11:30 is taken and 11:00 sits in its gap.
    expect(slots.body.data.slots.map((s: { start: string }) => s.start)).toEqual([
      AT('09:00'),
      AT('09:30'),
    ]);

    const clash = await api('post', `/bookings/${_id.toString()}/reschedule`).send({
      startsAt: AT('10:00'),
    });
    expect(clash.status).toBe(409);

    await Booking.deleteOne({ reference: 'BKG-OTHER1' });
    const moved = await api('post', `/bookings/${_id.toString()}/reschedule`).send({
      startsAt: AT('10:30'),
      message: 'Dr. Onyido is in court that morning.',
    });
    expect(moved.status).toBe(200);
    expectToMatchContract(moved, 'post', '/api/v1/admin/bookings/{id}/reschedule');
    expect(moved.body.data.startsAt).toBe(AT('10:30'));
    expect(sent.some((mail) => mail.text.includes('in court that morning'))).toBe(true);
  });

  it('reassigns to a free lawyer', async () => {
    const { _id } = await book();
    await book({ reference: 'BKG-MAYOMI', lawyer: mayomi });

    const free = await api('get', `/bookings/${_id.toString()}/lawyers`);
    expectToMatchContract(free, 'get', '/api/v1/admin/bookings/{id}/lawyers');
    expect(free.body.data).toEqual([]);

    await Booking.deleteOne({ reference: 'BKG-MAYOMI' });
    const res = await api('post', `/bookings/${_id.toString()}/reassign`).send({
      lawyer: mayomi.toString(),
    });
    expect(res.status).toBe(200);
    expectToMatchContract(res, 'post', '/api/v1/admin/bookings/{id}/reassign');
    expect(res.body.data.lawyer.id).toBe(mayomi.toString());
    expect(sent.map((mail) => mail.to)).toEqual(
      expect.arrayContaining(['kolawole-mayomi@spaajibade.test', 'john-onyido@spaajibade.test'])
    );
  });
});
