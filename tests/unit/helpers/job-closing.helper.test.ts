import { describe, expect, it } from 'vitest';
import { isJobClosed, startOfWatDay } from '../../../src/helpers/job-closing.helper.js';

describe('job closing (ADR-088)', () => {
  const closingDate = new Date('2026-11-30T00:00:00.000Z');

  it('starts the Lagos day at 23:00 UTC the evening before', () => {
    expect(startOfWatDay(new Date('2026-11-30T22:59:00.000Z')).toISOString()).toBe(
      '2026-11-29T23:00:00.000Z'
    );
    expect(startOfWatDay(new Date('2026-11-30T23:00:00.000Z')).toISOString()).toBe(
      '2026-11-30T23:00:00.000Z'
    );
  });

  it('keeps a role open until 23:59 WAT on its closing date', () => {
    expect(isJobClosed({ closingDate }, new Date('2026-11-30T22:59:59.000Z'))).toBe(false);
    expect(isJobClosed({ closingDate }, new Date('2026-11-30T23:00:00.000Z'))).toBe(true);
  });

  it('never closes by date when it does not close itself, and always when closed by hand', () => {
    const later = new Date('2027-06-01T12:00:00.000Z');
    expect(isJobClosed({ closingDate, autoClose: false }, later)).toBe(false);
    expect(isJobClosed({ closingDate: null }, later)).toBe(false);
    expect(isJobClosed({ isOpen: false, closingDate: null }, later)).toBe(true);
  });
});
