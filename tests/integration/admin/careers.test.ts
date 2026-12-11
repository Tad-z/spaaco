import { beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { buildTestApp } from '../../support/build-app.js';
import { setupTestDb } from '../../support/setup-db.js';
import { expectToMatchContract } from '../../support/contract.js';
import { createTestUser } from '../../support/auth.js';
import { Job, Page } from '../../../src/models/index.js';
import { revalidateClosedJobs } from '../../../src/jobs/job-closing.job.js';

/**
 * Careers (ADR-088): roles as the design's form makes them, closing
 * themselves at 23:59 WAT. The generic content CRUD and role enforcement are
 * tested elsewhere.
 */

setupTestDb();

const app = buildTestApp();
let token = '';

beforeEach(async () => {
  token = (await createTestUser({ role: 'hr' })).token;
});

const admin = (method: 'get' | 'post', path: string): request.Test =>
  request(app)[method](`/api/v1/admin${path}`).set('Authorization', `Bearer ${token}`);

const role = {
  title: 'Associate, Corporate Finance',
  description: '<p>About the role: the work, the team and the clients.</p>',
  requirements: '<p>Called to the Nigerian Bar, 2 to 4 years’ experience.</p>',
  employmentType: 'full_time',
  closingDate: '2099-01-29T00:00:00.000Z',
  autoClose: true,
  applyBy: 'email',
  applyEmail: 'HR@spaajibade.com',
  applySubject: 'Associate, Corporate Finance',
};

describe('a role from the New role form', () => {
  it('is created without a work mode, published, and shows how to apply', async () => {
    const created = await admin('post', '/content/jobs').send(role);
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    expectToMatchContract(created, 'post', '/api/v1/admin/content/jobs');
    expect(created.body.data).toMatchObject({ workMode: 'onsite', closed: false });

    await admin('post', `/content/jobs/${String(created.body.data.id)}/publish`);
    const res = await request(app).get(`/api/v1/jobs/${String(created.body.data.id)}`);

    expect(res.status).toBe(200);
    expectToMatchContract(res, 'get', '/api/v1/jobs/{id}');
    expect(res.body.data.requirements).toContain('Nigerian Bar');
    expect(res.body.data.apply).toEqual({
      by: 'email',
      email: 'hr@spaajibade.com',
      subject: 'Associate, Corporate Finance',
      url: null,
    });
  });

  it('serves the careers page HR email when the role has none (ADR-134)', async () => {
    await Page.create({
      key: 'careers',
      jobsSection: {
        title: 'Openings',
        emptyState: {
          title: 'None',
          body: '<p>None.</p>',
          ctaLabel: 'Send',
          email: 'careers@spaajibade.com',
        },
      },
    });
    const job = await Job.create({
      title: 'Trainee (NYSC)',
      description: '<p>About the traineeship.</p>',
      employmentType: 'one_year',
      status: 'published',
      publishedAt: new Date(),
    });

    const res = await request(app).get(`/api/v1/jobs/${String(job._id)}`);

    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expectToMatchContract(res, 'get', '/api/v1/jobs/{id}');
    expect(res.body.data.apply.email).toBe('careers@spaajibade.com');
    expect(res.body.data.employmentTypeLabel).toBe('One year');
  });

  it('refuses an unknown way to apply', async () => {
    const res = await admin('post', '/content/jobs').send({ ...role, applyBy: 'fax' });
    expect(res.status).toBe(400);
  });
});

describe('a role closing itself', () => {
  it('reads as closed after its date, leaves the site, and is revalidated once', async () => {
    const job = await Job.create({
      title: 'Trainee (NYSC)',
      description: '<p>About the traineeship.</p>',
      employmentType: 'nysc',
      status: 'published',
      publishedAt: new Date(),
      closingDate: new Date('2020-11-30T00:00:00.000Z'),
    });
    const kept = await Job.create({
      title: 'Paralegal',
      description: '<p>About the role.</p>',
      employmentType: 'full_time',
      status: 'published',
      publishedAt: new Date(),
      closingDate: new Date('2020-11-30T00:00:00.000Z'),
      autoClose: false,
    });

    const read = await admin('get', `/content/jobs/${String(job._id)}`);
    expect(read.body.data.closed).toBe(true);

    const listed = await request(app).get('/api/v1/jobs');
    expect(listed.body.data.map((item: { id: string }) => item.id)).toEqual([String(kept._id)]);

    // The night of 30 November: 23:58 WAT to 00:03 WAT.
    const since = new Date('2020-11-30T22:58:00.000Z');
    expect(await revalidateClosedJobs(since, new Date('2020-11-30T23:03:00.000Z'))).toBe(1);
    expect(await revalidateClosedJobs(since, new Date('2020-11-30T22:59:00.000Z'))).toBe(0);
  });
});
