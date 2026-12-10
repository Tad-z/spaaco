import mongoose from 'mongoose';
import type { Types } from 'mongoose';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { buildTestApp } from '../../support/build-app.js';
import { setupTestDb } from '../../support/setup-db.js';
import { expectToMatchContract } from '../../support/contract.js';
import { makeOfficeDoc, makePersonDoc } from '../../support/factories.js';
import { Booking, BookingLawyer, Office, Person } from '../../../src/models/index.js';
import { addDays, lagosDate } from '../../../src/helpers/booking-slots.helper.js';
import { setMailer } from '../../../src/services/notify.service.js';
import { setCaptcha } from '../../../src/services/captcha.service.js';
import type { SentMail } from '../../../src/interfaces/integrations/mailer.interface.js';

/**
 * Discuss a Mandate as a booking, from the site's side (ADR-111, ADR-112).
 * The slot rules themselves are unit-tested; this pins the wiring.
 */

setupTestDb();

const app = buildTestApp();

/** Ten days out: past the earliest-booking rule, inside the six-week horizon. */
const DAY = addDays(lagosDate(new Date()), 10);
const EVERY_DAY = (['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const).map((day) => ({
  day,
  start: '10:00',
  end: '11:00',
}));

let lawyerId = '';
const sent: SentMail[] = [];

beforeAll(async () => {
  await Promise.all(mongoose.modelNames().map((name) => mongoose.model(name).syncIndexes()));
});

async function bookable(slug: string, status: 'published' | 'draft'): Promise<Types.ObjectId> {
  const person = await Person.create(
    makePersonDoc({ slug, firstName: slug, status, email: `${slug}@spaajibade.test` })
  );
  const office = await Office.findOne({ slug: 'lagos' });
  const lawyer = await BookingLawyer.create({
    person: person._id,
    office: office?._id ?? null,
    meetingModes: ['teams'],
    weeklyHours: EVERY_DAY,
  });
  return lawyer._id;
}

beforeEach(async () => {
  sent.length = 0;
  setMailer({
    name: 'test',
    send: (mail: SentMail) => {
      sent.push(mail);
      return Promise.resolve();
    },
  });
  setCaptcha({ name: 'test', verify: () => Promise.resolve(true) });

  await Office.create({ ...makeOfficeDoc(), slug: 'lagos', status: 'published' });
  lawyerId = (await bookable('john-onyido', 'published')).toString();
  await bookable('draft-lawyer', 'draft');
});

describe('GET /bookings/lawyers', () => {
  it('lists bookable lawyers with published profiles only', async () => {
    const res = await request(app).get('/api/v1/bookings/lawyers');

    expect(res.status).toBe(200);
    expectToMatchContract(res, 'get', '/api/v1/bookings/lawyers');
    expect(res.body.data).toHaveLength(1);
    expect(res.body.data[0]).toMatchObject({
      id: lawyerId,
      office: { slug: 'lagos' },
      meetingModes: ['teams'],
    });
  });
});

describe('GET /bookings/slots', () => {
  it('answers the free slots for a day', async () => {
    const res = await request(app)
      .get('/api/v1/bookings/slots')
      .query({ lawyer: lawyerId, from: DAY, to: DAY });

    expect(res.status).toBe(200);
    expectToMatchContract(res, 'get', '/api/v1/bookings/slots');
    expect(res.body.data.slots.map((slot: { start: string }) => slot.start)).toEqual([
      `${DAY}T09:00:00.000Z`,
      `${DAY}T09:30:00.000Z`,
    ]);
  });

  it('refuses a range that runs backwards', async () => {
    const res = await request(app)
      .get('/api/v1/bookings/slots')
      .query({ lawyer: lawyerId, from: DAY, to: addDays(DAY, -1) });

    expect(res.status).toBe(400);
  });

  it('is a 404 for a lawyer who is not bookable', async () => {
    await BookingLawyer.updateOne({ _id: lawyerId }, { bookable: false });

    const res = await request(app)
      .get('/api/v1/bookings/slots')
      .query({ lawyer: lawyerId, from: DAY, to: DAY });

    expect(res.status).toBe(404);
  });
});

const booking = (overrides: Record<string, unknown> = {}): Record<string, unknown> => ({
  fullName: 'Chiamaka Obi',
  email: 'chiamaka.obi@example.com',
  organization: 'Obi Foods Ltd',
  summary: 'VAT on services we export to Ghana. We were assessed last month.',
  lawyer: lawyerId,
  startsAt: `${DAY}T09:00:00.000Z`,
  mode: 'teams',
  sourcePath: '/practice-areas/tax',
  consent: true,
  consentTextVersion: '2026-01',
  turnstileToken: 'test',
  ...overrides,
});

describe('POST /bookings', () => {
  it('books the slot and tells the client and the lawyer, the lawyer without client details', async () => {
    const res = await request(app).post('/api/v1/bookings').send(booking());

    expect(res.status).toBe(201);
    expectToMatchContract(res, 'post', '/api/v1/bookings');
    expect(res.body.data).toEqual({
      reference: expect.stringMatching(/^BKG-/) as unknown,
      confirmationMessage: 'Thank you. Your request has been sent.',
    });

    const stored = await Booking.findOne({ reference: res.body.data.reference }).lean();
    expect(stored).toMatchObject({ status: 'new', holdsSlot: true, durationMinutes: 30 });

    const toClient = sent.find((mail) => mail.to === 'chiamaka.obi@example.com');
    const toLawyer = sent.find((mail) => mail.to === 'john-onyido@spaajibade.test');
    expect(toClient?.text).toContain('Dear Chiamaka');
    expect(toLawyer?.text).toContain(res.body.data.reference as string);
    expect(toLawyer?.text).not.toContain('Chiamaka');
    expect(toLawyer?.text).not.toContain('Ghana');

    // The slot is no longer offered.
    const slots = await request(app)
      .get('/api/v1/bookings/slots')
      .query({ lawyer: lawyerId, from: DAY, to: DAY });
    expect(slots.body.data.slots).toHaveLength(0);
  });

  it('refuses a booking without consent', async () => {
    const res = await request(app)
      .post('/api/v1/bookings')
      .send(booking({ consent: false }));

    expect(res.status).toBe(400);
    expect(await Booking.countDocuments()).toBe(0);
  });

  it('never double-books a slot, even when two arrive together', async () => {
    const [first, second] = await Promise.all([
      request(app).post('/api/v1/bookings').send(booking()),
      request(app)
        .post('/api/v1/bookings')
        .send(booking({ email: 'other@example.com' })),
    ]);

    expect([first.status, second.status].sort()).toEqual([201, 409]);
    expect(await Booking.countDocuments()).toBe(1);
  });

  it('refuses a time that is not one of the slots', async () => {
    const res = await request(app)
      .post('/api/v1/bookings')
      .send(booking({ startsAt: `${DAY}T09:10:00.000Z` }));

    expect(res.status).toBe(409);
  });
});
