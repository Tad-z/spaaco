import { TEST_ENV } from './test-env.js';

// Runs before any test module is imported, so src/config/env.ts sees a valid
// environment when it parses process.env at import time.
for (const [key, value] of Object.entries(TEST_ENV)) {
  process.env[key] = value;
}

/**
 * One upload directory per worker, the same way the database is partitioned.
 *
 * The local storage driver writes real files, and two test files running in
 * parallel workers must not share one directory, or one file's cleanup can
 * delete what another is about to read.
 */
const worker = process.env.VITEST_POOL_ID ?? process.env.VITEST_WORKER_ID ?? '1';

process.env.UPLOAD_DIR = `${TEST_ENV.UPLOAD_DIR ?? './.uploads-test'}/w${worker}`;
