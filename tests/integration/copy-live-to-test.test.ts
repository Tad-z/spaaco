import { describe, expect, it } from 'vitest';
import mongoose from 'mongoose';
import { setupTestDb } from '../support/setup-db.js';
import { assertSafeTarget, copyLiveToTest } from '../../scripts/copy-live-to-test.js';
import { User } from '../../src/models/index.js';

/** The test database is live's content without its personal data (ADR-162). */

setupTestDb();

const PASSWORD = 'a-one-time-password';

describe('copyLiveToTest', () => {
  it('copies content, leaves personal data out and replaces the accounts', async () => {
    const live = mongoose.connection.useDb('live_source');
    await live.collection('insights').insertMany([{ slug: 'a' }, { slug: 'b' }]);
    await live.collection('messages').insertOne({ email: 'client@example.com' });
    await live.collection('users').insertOne({ username: 'live-only' });
    const testDb = mongoose.connection.db;
    if (testDb === undefined) throw new Error('not connected');
    await testDb.collection('messages').insertOne({ email: 'old-test@example.com' });

    const result = await copyLiveToTest(live, {
      ADMIN_TEMP_PASSWORD: PASSWORD,
      BUSINESS_DEV_TEMP_PASSWORD: PASSWORD,
      COO_TEMP_PASSWORD: PASSWORD,
      HR_TEMP_PASSWORD: PASSWORD,
    });

    expect(result.copied.insights).toBe(2);
    expect(result.copied.messages).toBeUndefined();
    expect(result.emptied).toContain('messages');
    expect(await testDb.collection('messages').countDocuments()).toBe(0);
    const usernames = (await User.find().select('username').lean()).map((u) => u.username);
    expect(usernames.sort()).toEqual(['admin', 'business_dev', 'coo', 'hr']);
    await live.dropDatabase();
  });
});

describe('assertSafeTarget', () => {
  const live = 'mongodb+srv://u:p@cluster0.example.net/spaaco?retryWrites=true';

  it('refuses the live database and names without "test"', () => {
    expect(() => {
      assertSafeTarget(live, live);
    }).toThrow();
    expect(() => {
      assertSafeTarget(live, 'mongodb+srv://u:p@cluster0.example.net/other');
    }).toThrow();
    expect(() => {
      assertSafeTarget(live, 'mongodb+srv://u:p@cluster0.example.net/spaaco-test');
    }).not.toThrow();
  });

  it('reads replica-set strings that list several hosts', () => {
    const hosts = 'mongodb://u:p@a.example.net:27017,b.example.net:27017';
    expect(() => {
      assertSafeTarget(`${hosts}/spaaco?ssl=true`, `${hosts}/spaaco?ssl=true`);
    }).toThrow();
    expect(() => {
      assertSafeTarget(`${hosts}/spaaco?ssl=true`, `${hosts}/spaaco-test?ssl=true`);
    }).not.toThrow();
  });
});
