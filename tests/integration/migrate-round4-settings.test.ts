import { describe, expect, it } from 'vitest';
import { Types } from 'mongoose';
import { setupTestDb } from '../support/setup-db.js';
import { migrateRound4Settings } from '../../scripts/migrate-round4-settings.js';
import { Settings } from '../../src/models/index.js';

/** Bookings became enquiries: the firm's office routing moves across (ADR-150). */

setupTestDb();

describe('migrateRound4Settings', () => {
  it('renames the booking routing to enquiries, drops reviews and is idempotent', async () => {
    const route = { office: new Types.ObjectId(), emails: ['lagos@example.com'] };
    await Settings.collection.insertOne({
      key: 'site',
      notifications: { bookingsByOffice: [route], reviews: { to: [] } },
    });

    expect(await migrateRound4Settings()).toEqual({ renamed: 1, dropped: 1 });
    expect(await migrateRound4Settings()).toEqual({ renamed: 0, dropped: 0 });

    const stored = await Settings.collection.findOne({ key: 'site' });
    expect(stored?.notifications).toEqual({ enquiriesByOffice: [route] });
  });
});
