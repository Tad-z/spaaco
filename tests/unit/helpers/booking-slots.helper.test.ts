import { describe, expect, it } from 'vitest';
import {
  computeFreeSlots,
  earliestStart,
  formatLagos,
  isFreeSlot,
  lagosDate,
  lagosInstant,
} from '../../../src/helpers/booking-slots.helper.js';
import type { SlotInput } from '../../../src/helpers/booking-slots.helper.js';
import { canMoveTo, holdsSlot } from '../../../src/helpers/booking-status.helper.js';
import { buildIcs } from '../../../src/helpers/ics.helper.js';
import { fillPlaceholders } from '../../../src/helpers/placeholder.helper.js';

/** Friday 4 December 2026, 08:00 in Lagos. Monday 7 December is the next working day. */
const NOW = new Date('2026-12-04T07:00:00.000Z');

const base = (overrides: Partial<SlotInput> = {}): SlotInput => ({
  range: { from: '2026-12-07', to: '2026-12-07' },
  now: NOW,
  rules: { meetingMinutes: 30, gapMinutes: 15, horizonWeeks: 6, earliest: 'next_working_day' },
  weeklyHours: [{ day: 'mon', start: '10:00', end: '12:00' }],
  timeOff: [],
  holidays: [],
  busy: [],
  ...overrides,
});

const times = (input: SlotInput): string[] =>
  computeFreeSlots(input).map((slot) =>
    new Date(slot.start.getTime() + 3_600_000).toISOString().slice(11, 16)
  );

describe('Lagos time', () => {
  it('is UTC+1 all year', () => {
    expect(lagosInstant('2026-07-01', '10:00').toISOString()).toBe('2026-07-01T09:00:00.000Z');
    expect(lagosInstant('2026-12-01', '00:30').toISOString()).toBe('2026-11-30T23:30:00.000Z');
    expect(lagosDate(new Date('2026-11-30T23:30:00.000Z'))).toBe('2026-12-01');
    expect(formatLagos(new Date('2026-12-01T09:00:00.000Z'))).toBe(
      'Tuesday 1 December 2026 at 10:00'
    );
  });
});

describe('computeFreeSlots', () => {
  it('steps through each window by the meeting length', () => {
    expect(times(base())).toEqual(['10:00', '10:30', '11:00', '11:30']);
  });

  it('follows a 45-minute length without overrunning the window', () => {
    expect(times(base({ rules: { ...base().rules, meetingMinutes: 45 } }))).toEqual([
      '10:00',
      '10:45',
    ]);
  });

  it('keeps the gap either side of a booked meeting', () => {
    const busy = [
      { start: lagosInstant('2026-12-07', '10:30'), end: lagosInstant('2026-12-07', '11:00') },
    ];
    // 10:00–10:30 ends inside the gap before, 11:00 starts inside the gap after.
    expect(times(base({ busy }))).toEqual(['11:30']);
  });

  it('skips public holidays and time off', () => {
    expect(times(base({ holidays: ['2026-12-07'] }))).toEqual([]);
    expect(times(base({ timeOff: [{ from: '2026-12-05', to: '2026-12-08' }] }))).toEqual([]);
  });

  it('offers nothing before the earliest-booking rule or past the horizon', () => {
    const friday = base({ range: { from: '2026-12-04', to: '2026-12-04' } });
    expect(
      times({ ...friday, weeklyHours: [{ day: 'fri', start: '10:00', end: '11:00' }] })
    ).toEqual([]);
    expect(times(base({ range: { from: '2027-03-01', to: '2027-03-01' } }))).toEqual([]);
  });

  it('lets the same day count when the rule allows it, from now on', () => {
    const today = base({
      range: { from: '2026-12-04', to: '2026-12-04' },
      now: new Date('2026-12-04T09:10:00.000Z'), // 10:10 in Lagos
      rules: { ...base().rules, earliest: 'same_day' },
      weeklyHours: [{ day: 'fri', start: '10:00', end: '11:30' }],
    });
    expect(times(today)).toEqual(['10:30', '11:00']);
  });
});

describe('earliestStart', () => {
  it('skips the weekend and holidays for the next working day', () => {
    expect(earliestStart(NOW, 'next_working_day', new Set(['2026-12-07'])).toISOString()).toBe(
      lagosInstant('2026-12-08', '00:00').toISOString()
    );
    expect(earliestStart(NOW, 'next_day', new Set()).toISOString()).toBe(
      lagosInstant('2026-12-05', '00:00').toISOString()
    );
  });
});

describe('isFreeSlot', () => {
  it('accepts only an offered start time', () => {
    expect(isFreeSlot(base(), lagosInstant('2026-12-07', '10:30'))).toBe(true);
    expect(isFreeSlot(base(), lagosInstant('2026-12-07', '10:15'))).toBe(false);
  });
});

describe('the booking pipeline', () => {
  it('allows only the designed moves', () => {
    expect(canMoveTo('new', 'confirmed')).toBe(true);
    expect(canMoveTo('confirmed', 'met')).toBe(true);
    expect(canMoveTo('met', 'engaged')).toBe(true);
    expect(canMoveTo('on_hold', 'confirmed')).toBe(true);
    expect(canMoveTo('new', 'met')).toBe(false);
    expect(canMoveTo('engaged', 'declined')).toBe(false);
    expect(canMoveTo('cancelled', 'confirmed')).toBe(false);
  });

  it('frees the slot only when declined or cancelled', () => {
    expect(holdsSlot('on_hold')).toBe(true);
    expect(holdsSlot('cancelled')).toBe(false);
    expect(holdsSlot('declined')).toBe(false);
  });
});

describe('emails', () => {
  it('builds a UTC event with escaped text', () => {
    const ics = buildIcs({
      uid: 'BKG-1@spaajibade.com',
      sequence: 2,
      start: new Date('2026-12-07T09:00:00.000Z'),
      end: new Date('2026-12-07T09:30:00.000Z'),
      summary: 'Meeting, S.P.A. Ajibade & Co.',
      description: 'Line one\nLine two',
      location: 'Lagos',
      now: new Date('2026-12-04T07:00:00.000Z'),
    });
    expect(ics).toContain('DTSTART:20261207T090000Z\r\n');
    expect(ics).toContain('SUMMARY:Meeting\\, S.P.A. Ajibade & Co.\r\n');
    expect(ics).toContain('DESCRIPTION:Line one\\nLine two\r\n');
    expect(ics).toContain('SEQUENCE:2\r\n');
  });

  it('fills known placeholders and leaves unknown ones as written', () => {
    expect(fillPlaceholders('Dear {firstName}, {nope}', { firstName: 'Ada' })).toBe(
      'Dear Ada, {nope}'
    );
  });
});
