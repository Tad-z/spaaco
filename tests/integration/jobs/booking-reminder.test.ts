import { Types } from 'mongoose';
import { beforeEach, describe, expect, it } from 'vitest';
import { setupTestDb } from '../../support/setup-db.js';
import { Booking } from '../../../src/models/index.js';
import { runBookingReminders } from '../../../src/jobs/booking-reminder.job.js';
import { setMailer } from '../../../src/services/notify.service.js';
import type { SentMail } from '../../../src/interfaces/integrations/mailer.interface.js';

/** The day-before reminder (ADR-113): from 09:00 Lagos, once per booking. */

setupTestDb();

const sent: SentMail[] = [];

beforeEach(async () => {
  sent.length = 0;
  setMailer({
    name: 'test',
    send: (mail: SentMail) => {
      sent.push(mail);
      return Promise.resolve();
    },
  });

  // Tuesday 15 December 2026, 10:00 Lagos.
  await Booking.create({
    reference: 'BKG-REMIND',
    fullName: 'Chiamaka Obi',
    email: 'chiamaka.obi@example.com',
    summary: 'VAT on services we export to Ghana.',
    consent: { given: true, textVersion: '2026-01', at: new Date() },
    ipHash: 'a'.repeat(64),
    lawyer: new Types.ObjectId(),
    startsAt: new Date('2026-12-15T09:00:00.000Z'),
    endsAt: new Date('2026-12-15T09:30:00.000Z'),
    durationMinutes: 30,
    mode: 'teams',
    status: 'confirmed',
  });
});

describe('booking reminders', () => {
  it('waits for 09:00 Lagos the day before, then reminds once', async () => {
    expect(await runBookingReminders(new Date('2026-12-14T07:55:00.000Z'))).toBe(0);

    expect(await runBookingReminders(new Date('2026-12-14T08:05:00.000Z'))).toBe(1);
    expect(sent[0]?.to).toBe('chiamaka.obi@example.com');
    expect(sent[0]?.text).toContain('Tuesday 15 December 2026 at 10:00');

    expect(await runBookingReminders(new Date('2026-12-14T08:20:00.000Z'))).toBe(0);
    expect(sent).toHaveLength(1);
  });

  it('skips a booking that is not confirmed', async () => {
    await Booking.updateOne({ reference: 'BKG-REMIND' }, { status: 'new' });

    expect(await runBookingReminders(new Date('2026-12-14T08:05:00.000Z'))).toBe(0);
  });
});
