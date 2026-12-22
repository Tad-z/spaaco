import mongoose from 'mongoose';
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import { buildTestApp } from '../../support/build-app.js';
import { setupTestDb } from '../../support/setup-db.js';
import { expectToMatchContract } from '../../support/contract.js';
import { createTestUser } from '../../support/auth.js';
import { runSeed } from '../../../scripts/seed.js';
import {
  makeDocumentMedia,
  makeInsightDoc,
  makeMedia,
  makePersonDoc,
  makePracticeAreaDoc,
} from '../../support/factories.js';
import { Insight, Media, Page, Person, PracticeArea, Role } from '../../../src/models/index.js';

/**
 * Insights editorial (ADR-091 to ADR-094): post types, categories, the review
 * workflow, bulk actions and the unpublish options. Role enforcement lives in
 * roles.test.ts.
 */

setupTestDb();

const app = buildTestApp();
let token = '';

beforeAll(async () => {
  await Promise.all(mongoose.modelNames().map((name) => mongoose.model(name).syncIndexes()));
});

beforeEach(async () => {
  token = (await createTestUser({ role: 'business_dev' })).token;
});

type Method = 'get' | 'post' | 'patch' | 'put' | 'delete';

const admin = (method: Method, path: string): request.Test =>
  request(app)[method](`/api/v1/admin${path}`).set('Authorization', `Bearer ${token}`);

const publish = (id: string): request.Test =>
  admin('post', `/content/insights/${id}/publish`).send({});

const livePost = (overrides = {}): Promise<{ _id: mongoose.Types.ObjectId; slug: string }> =>
  Insight.create(makeInsightDoc({ status: 'published', publishedAt: new Date(), ...overrides }));

describe('post types (ADR-091)', () => {
  it('creates an event whose type sets the format, and serves its details publicly', async () => {
    const created = await admin('post', '/content/insights').send({
      title: 'Breakfast seminar on the new tax rules',
      type: 'event',
      categories: ['events'],
      event: {
        startsAt: '2099-01-21T07:00:00.000Z',
        endsAt: '2099-01-21T09:30:00.000Z',
        venue: 'Victoria Island, Lagos',
        registrationUrl: 'https://example.com/register',
        closeRegistration: true,
      },
    });
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    expectToMatchContract(created, 'post', '/api/v1/admin/content/insights');
    expect(created.body.data).toMatchObject({ type: 'event', format: 'article' });

    await publish(created.body.data.id).expect(200);
    const res = await request(app).get(`/api/v1/insights/${created.body.data.slug}`);

    expectToMatchContract(res, 'get', '/api/v1/insights/{slug}');
    expect(res.body.data.type).toBe('event');
    expect(res.body.data.event).toEqual({
      startsAt: '2099-01-21T07:00:00.000Z',
      endsAt: '2099-01-21T09:30:00.000Z',
      venue: 'Victoria Island, Lagos',
      registrationUrl: 'https://example.com/register',
      isPast: false,
    });
  });

  it('marks a past event and hides its registration link when registration closes', async () => {
    const post = await livePost({
      title: 'Annual Business Luncheon',
      type: 'event',
      event: {
        startsAt: new Date('2020-11-04T11:00:00Z'),
        endsAt: null,
        venue: 'Lagos',
        registrationUrl: 'https://example.com/register',
        closeRegistration: true,
      },
    });

    const res = await request(app).get(`/api/v1/insights/${post.slug}`);

    expect(res.body.data.event).toMatchObject({ isPast: true, registrationUrl: null });
  });

  it('refuses a format that contradicts the type', async () => {
    const res = await admin('post', '/content/insights').send({
      title: 'A video that says it is an article',
      type: 'video',
      format: 'article',
      videoUrl: 'https://youtu.be/abc',
      categories: ['articles'],
    });

    expect(res.status).toBe(400);
    expect(res.body.error.details).toEqual(
      expect.arrayContaining([expect.objectContaining({ path: 'format' })])
    );
  });

  it('gives an external publication its link and, only when allowed, its PDF', async () => {
    const pdf = await Media.create(makeDocumentMedia());
    const created = await admin('post', '/content/insights').send({
      title: 'ICLG: Tax Laws and Regulations 2026, Nigeria chapter',
      type: 'external_publication',
      categories: ['articles'],
      externalUrl: 'https://iclg.com/practice-areas/tax',
      document: pdf._id.toString(),
      publication: { publisher: 'ICLG', shareDocument: false },
    });
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    await publish(created.body.data.id).expect(200);

    const hidden = await request(app).get(`/api/v1/insights/${created.body.data.slug}`);
    expect(hidden.body.data.cta).toEqual({
      label: 'Read on ICLG',
      url: 'https://iclg.com/practice-areas/tax',
    });
    expect(hidden.body.data.publication).toMatchObject({ publisher: 'ICLG', document: null });

    await Insight.updateOne(
      { _id: created.body.data.id },
      { $set: { 'publication.shareDocument': true } }
    );
    const shared = await request(app).get(`/api/v1/insights/${created.body.data.slug}`);
    expect(shared.body.data.publication.document).not.toBeNull();
  });

  it('links an announcement to a profile, a gallery to its event, and sets a share image', async () => {
    const partner = await Person.create(
      makePersonDoc({ lastName: 'Partner', status: 'published', publishedAt: new Date() })
    );
    const event = await livePost({ title: 'Annual Business Luncheon', type: 'event' });
    const image = await Media.create(makeMedia());

    const gallery = await livePost({
      title: 'Annual Business Luncheon: photos',
      type: 'gallery',
      linkedPost: event._id,
      linkedPerson: partner._id,
      seo: { title: 'Luncheon photos', description: null, ogImage: image._id },
    });

    const res = await request(app).get(`/api/v1/insights/${gallery.slug}`);
    expectToMatchContract(res, 'get', '/api/v1/insights/{slug}');
    expect(res.body.data.linkedPost).toMatchObject({ slug: event.slug, type: 'event' });
    expect(res.body.data.linkedPerson.slug).toBeDefined();
    expect(res.body.data.seo.title).toBe('Luncheon photos');
    expect(res.body.data.seo.ogImage).not.toBeNull();

    const back = await request(app).get(`/api/v1/insights/${event.slug}`);
    expect(back.body.data.linkedFrom).toEqual([
      expect.objectContaining({ slug: gallery.slug, type: 'gallery' }),
    ]);
  });
});

describe('categories (ADR-092)', () => {
  const categories = (): request.Test => admin('get', '/insight-categories');

  it('lists the built-in categories with counts and public paths', async () => {
    await livePost({ categories: ['events'] });

    const res = await categories();

    expectToMatchContract(res, 'get', '/api/v1/admin/insight-categories');
    expect(res.body.data.map((c: { key: string }) => c.key)).toEqual([
      'firm_news',
      'articles',
      'insights',
      'regulatory_updates',
      'events',
      'pro_bono',
    ]);
    expect(res.body.data[4]).toMatchObject({ postCount: 1, path: '/insights?category=events' });
    expect(res.body.data[5]).toMatchObject({ system: true, showInMenu: false });
  });

  it('adds a category that posts can use and the menu shows last', async () => {
    await runSeed();
    const created = await admin('post', '/insight-categories').send({
      name: 'Client alerts',
      description: 'Short alerts on new laws.',
    });
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    expectToMatchContract(created, 'post', '/api/v1/admin/insight-categories');
    expect(created.body.data).toMatchObject({ key: 'client_alerts', showInMenu: true });

    const post = await admin('post', '/content/insights').send({
      title: 'A client alert',
      categories: ['client_alerts'],
    });
    expect(post.status, JSON.stringify(post.body)).toBe(201);

    const site = await request(app).get('/api/v1/site');
    const insightsMenu = site.body.data.nav.find((item: { href: string }) =>
      item.href.startsWith('/insights')
    );
    expect(insightsMenu.children.at(-1)).toEqual({
      label: 'Client alerts',
      href: '/insights?category=client_alerts',
      kind: 'internal',
    });
  });

  it('refuses a nameless category and a post in a category that does not exist', async () => {
    const nameless = await admin('post', '/insight-categories').send({ name: '' });
    const orphan = await admin('post', '/content/insights').send({
      title: 'Nowhere',
      categories: ['no_such_category'],
    });

    expect(nameless.status).toBe(400);
    expect(orphan.status).toBe(400);
  });

  it('renames a category on every card, and reorders the menu', async () => {
    await runSeed();
    const list = (await categories()).body.data as { id: string; key: string }[];
    const events = list.find((c) => c.key === 'events');
    const post = await livePost({ categories: ['events'] });

    const renamed = await admin('patch', `/insight-categories/${String(events?.id)}`).send({
      name: 'Events & seminars',
    });
    expectToMatchContract(renamed, 'patch', '/api/v1/admin/insight-categories/{id}');
    await admin('put', '/insight-categories/order')
      .send({ ids: [String(events?.id)] })
      .expect(204);

    const card = await request(app).get(`/api/v1/insights/${post.slug}`);
    expect(card.body.data.categoryLabels).toEqual(['Events & seminars']);
    const page = await request(app).get('/api/v1/pages/insights');
    expectToMatchContract(page, 'get', '/api/v1/pages/{key}');
    expect(page.body.data.categoryFilters[1]).toEqual({
      value: 'events',
      label: 'Events & seminars',
    });
  });

  it('keeps a category while posts use it, and answers 404 for one that is gone', async () => {
    const list = (await categories()).body.data as { id: string; key: string }[];
    await livePost({ categories: ['articles'] });
    const articles = list.find((c) => c.key === 'articles');

    const inUse = await admin('delete', `/insight-categories/${String(articles?.id)}`);
    const missing = await admin('patch', '/insight-categories/665f1a2b3c4d5e6f70819293').send({
      name: 'Gone',
    });

    expect(inUse.status).toBe(409);
    expect(missing.status).toBe(404);
  });
});

describe('the review workflow (ADR-093)', () => {
  const as = (userToken: string, method: Method, path: string): request.Test =>
    request(app)[method](`/api/v1/admin${path}`).set('Authorization', `Bearer ${userToken}`);

  it('runs submit, comment, send back, resolve, resubmit and approve with a schedule', async () => {
    const writer = await Person.create(makePersonDoc({ lastName: 'Writer' }));
    // Saves but does not publish, so the reviewer's lock applies (ADR-133).
    await Role.create({ key: 'writer', name: 'Writer', permissions: ['edit_pages'] });
    const author = await createTestUser({ role: 'writer', person: writer._id });
    const reviewer = await createTestUser({ role: 'coo' });
    const post = await Insight.create(
      makeInsightDoc({
        title: 'New tax rules',
        body: '<p>Second paragraph.</p>',
        author: writer._id,
      })
    );
    const id = post._id.toString();

    const reviewers = await as(author.token, 'get', '/insights/reviewers');
    expectToMatchContract(reviewers, 'get', '/api/v1/admin/insights/reviewers');
    expect(reviewers.body.data.map((r: { id: string }) => r.id)).toContain(
      reviewer.user._id.toString()
    );

    const submitted = await as(author.token, 'post', `/insights/${id}/submit`).send({
      reviewer: reviewer.user._id.toString(),
      note: 'Ready for a first look.',
    });
    expect(submitted.status, JSON.stringify(submitted.body)).toBe(200);
    expectToMatchContract(submitted, 'post', '/api/v1/admin/insights/{id}/submit');
    expect(submitted.body.data.review).toMatchObject({ state: 'in_review', comments: [] });
    const bell = await as(reviewer.token, 'get', '/notifications');
    expect(bell.body.data[0]).toMatchObject({ type: 'review_requested', body: 'New tax rules' });

    const commented = await as(reviewer.token, 'post', `/insights/${id}/comments`).send({
      quote: 'Second paragraph.',
      body: 'Add the date the new rules take effect.',
    });
    expectToMatchContract(commented, 'post', '/api/v1/admin/insights/{id}/comments');
    const commentId = commented.body.data.review.comments[0].id as string;

    const sentBack = await as(reviewer.token, 'post', `/insights/${id}/send-back`).send({
      message: 'Good piece. Two small changes.',
    });
    expectToMatchContract(sentBack, 'post', '/api/v1/admin/insights/{id}/send-back');
    expect(sentBack.body.data.review).toMatchObject({
      state: 'changes_requested',
      previous: { title: 'New tax rules', body: '<p>Second paragraph.</p>' },
    });
    const authorBell = await as(author.token, 'get', '/notifications');
    expect(authorBell.body.data[0].type).toBe('comment_mention');

    const resolved = await as(author.token, 'patch', `/insights/${id}/comments/${commentId}`).send({
      resolved: true,
    });
    expectToMatchContract(resolved, 'patch', '/api/v1/admin/insights/{id}/comments/{commentId}');
    expect(resolved.body.data.review.comments[0].resolvedAt).not.toBeNull();

    const resubmitted = await as(author.token, 'post', `/insights/${id}/submit`).send({
      reviewer: reviewer.user._id.toString(),
    });
    expect(resubmitted.body.data.review).toMatchObject({ state: 'in_review' });
    expect(resubmitted.body.data.review.comments).toHaveLength(1);

    const inReview = await admin('get', '/content/insights?review=in_review');
    expect(inReview.body.data.map((p: { id: string }) => p.id)).toEqual([id]);

    const at = new Date(Date.now() + 86_400_000).toISOString();
    const approved = await as(reviewer.token, 'post', `/insights/${id}/approve`).send({ at });
    expect(approved.status, JSON.stringify(approved.body)).toBe(200);
    expectToMatchContract(approved, 'post', '/api/v1/admin/insights/{id}/approve');
    expect(approved.body.data.review.state).toBe('approved');
    expect(approved.body.data.draftState.scheduledFor).toBe(at);
  });

  it('lets the author edit until the reviewer opens the post (ADR-133)', async () => {
    const writer = await Person.create(makePersonDoc({ lastName: 'Writer' }));
    // Saves but does not publish, so the reviewer's lock applies (ADR-133).
    await Role.create({ key: 'writer', name: 'Writer', permissions: ['edit_pages'] });
    const author = await createTestUser({ role: 'writer', person: writer._id });
    const reviewer = await createTestUser({ role: 'coo' });
    const post = await Insight.create(makeInsightDoc({ title: 'Draft', author: writer._id }));
    const id = post._id.toString();
    await as(author.token, 'post', `/insights/${id}/submit`)
      .send({ reviewer: reviewer.user._id.toString() })
      .expect(200);
    const edit = async (): Promise<request.Response> => {
      const read = await as(author.token, 'get', `/content/insights/${id}`);
      return as(author.token, 'patch', `/content/insights/${id}`)
        .set('If-Match', String(read.body.data.revision))
        .send({ title: 'Draft, edited' });
    };

    expect((await edit()).status).toBe(200);
    const opened = await as(reviewer.token, 'get', `/content/insights/${id}`);
    expect(opened.body.data.review.openedAt).not.toBeNull();
    expect((await edit()).status).toBe(409);
  });

  it('refuses a submission without a reviewer, or to someone who cannot approve', async () => {
    const post = await Insight.create(makeInsightDoc());
    const author = await createTestUser({ role: 'hr' });

    const missing = await admin('post', `/insights/${post._id.toString()}/submit`).send({});
    const notAReviewer = await admin('post', `/insights/${post._id.toString()}/submit`).send({
      reviewer: author.user._id.toString(),
    });

    expect(missing.status).toBe(400);
    expect(notAReviewer.status).toBe(400);
  });

  it('answers 404 for a post that does not exist and 409 for a comment outside review', async () => {
    const post = await Insight.create(makeInsightDoc());
    const reviewer = await createTestUser({ role: 'coo' });

    const missing = await admin('post', '/insights/665f1a2b3c4d5e6f70819293/submit').send({
      reviewer: reviewer.user._id.toString(),
    });
    const early = await admin('post', `/insights/${post._id.toString()}/comments`).send({
      quote: 'x',
      body: 'y',
    });

    expect(missing.status).toBe(404);
    expect(early.status).toBe(409);
  });
});

describe('bulk changes, unpublish options and the duplicate warning (ADR-094)', () => {
  const area = (title: string): Promise<{ _id: mongoose.Types.ObjectId }> =>
    PracticeArea.create(
      makePracticeAreaDoc({
        title,
        shortLabel: title,
        status: 'published',
        publishedAt: new Date(),
      })
    );

  it('adds a practice area to many live posts at once', async () => {
    const privacy = await area('Data Protection');
    const posts = await Promise.all([livePost({ title: 'One' }), livePost({ title: 'Two' })]);

    const res = await admin('post', '/insights/bulk').send({
      ids: posts.map((post) => post._id.toString()),
      action: 'add_practice_area',
      practiceArea: privacy._id.toString(),
    });

    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expectToMatchContract(res, 'post', '/api/v1/admin/insights/bulk');
    expect(res.body.data.updated).toBe(2);
    const stored = await Insight.find({ practiceAreas: privacy._id }).countDocuments();
    expect(stored).toBe(2);
  });

  it('refuses a fifth practice area, and an unknown post', async () => {
    const areas = await Promise.all(['A1', 'A2', 'A3', 'A4', 'A5'].map(area));
    const full = await livePost({ practiceAreas: areas.slice(0, 4).map((a) => a._id) });

    const fifth = await admin('post', '/insights/bulk').send({
      ids: [full._id.toString()],
      action: 'add_practice_area',
      practiceArea: String(areas[4]?._id),
    });
    const unknown = await admin('post', '/insights/bulk').send({
      ids: ['665f1a2b3c4d5e6f70819293'],
      action: 'unpublish',
    });

    expect(fifth.status).toBe(400);
    expect(unknown.status).toBe(404);
  });

  it('unpublishes with a redirect to the listing and takes the post off the carousel', async () => {
    await runSeed();
    const post = await livePost({ title: 'Paralegals and confidentiality', featured: true });
    await Page.updateOne(
      { key: 'insights' },
      { $set: { featuredCarousel: { mode: 'pick', posts: [post._id] } } }
    );

    const res = await admin('post', `/insights/${post._id.toString()}/unpublish`).send({
      redirect: 'listing',
    });

    expect(res.status, JSON.stringify(res.body)).toBe(200);
    expectToMatchContract(res, 'post', '/api/v1/admin/insights/{id}/unpublish');
    expect(res.body.data.status).toBe('draft');
    const resolved = await request(app).get(
      `/api/v1/redirects/resolve?path=/insights/${post.slug}`
    );
    expect(resolved.body.data.to).toBe('/insights');
    const page = await Page.findOne({ key: 'insights' }).lean();
    expect(page?.featuredCarousel?.posts).toEqual([]);
  });

  it('needs a live post to redirect to, and answers 404 for a missing post', async () => {
    const post = await livePost();

    const noTarget = await admin('post', `/insights/${post._id.toString()}/unpublish`).send({
      redirect: 'post',
    });
    const missing = await admin('post', '/insights/665f1a2b3c4d5e6f70819293/unpublish').send({});

    expect(noTarget.status).toBe(400);
    expect(missing.status).toBe(404);
  });

  it('warns that a draft may repeat a live post, on the title alone (ADR-157)', async () => {
    const realEstate = await area('Real Estate and Succession');
    const paragraph =
      'When two people hold title to the same land, the courts look at which valid grant came first.';
    const live = await livePost({
      title: 'Double Allocation of Land, Conflicting Titles and the Doctrine of Priority',
      practiceAreas: [realEstate._id],
    });
    // The same paragraph under another title is no longer a match.
    await livePost({ title: 'Land registry reforms', body: `<p>${paragraph}</p>` });
    const draft = await Insight.create(
      makeInsightDoc({
        title: 'Double Allocation of Land and Conflicting Titles in Lagos',
        body: `<p>${paragraph}</p>`,
        practiceAreas: [realEstate._id],
      })
    );

    const res = await admin('get', `/insights/${draft._id.toString()}/duplicates`);
    const missing = await admin('get', '/insights/665f1a2b3c4d5e6f70819293/duplicates');

    expectToMatchContract(res, 'get', '/api/v1/admin/insights/{id}/duplicates');
    expect(res.body.data).toEqual([
      expect.objectContaining({
        post: expect.objectContaining({ slug: live.slug }),
        similarTitle: true,
        samePracticeArea: true,
      }),
    ]);
    expect(missing.status).toBe(404);
  });

  it("filters posts by practice area and schedule, and counts each area's posts", async () => {
    const area = await PracticeArea.create(makePracticeAreaDoc({ status: 'published' }));
    const tagged = await livePost({ practiceAreas: [area._id] });
    await livePost();
    const later = await Insight.create(makeInsightDoc());
    const at = new Date(Date.now() + 86_400_000).toISOString();
    await admin('post', `/content/insights/${later._id.toString()}/publish`)
      .send({ at })
      .expect(200);

    const byArea = await admin('get', `/content/insights?practiceArea=${area._id.toString()}`);
    const scheduled = await admin('get', '/content/insights?scheduled=true');
    const areas = await admin('get', '/content/practice-areas');

    expectToMatchContract(byArea, 'get', '/api/v1/admin/content/insights');
    expect(byArea.body.data.map((p: { id: string }) => p.id)).toEqual([tagged._id.toString()]);
    expect(scheduled.body.data.map((p: { id: string }) => p.id)).toEqual([later._id.toString()]);
    expectToMatchContract(areas, 'get', '/api/v1/admin/content/practice-areas');
    expect(areas.body.data[0].taggedPosts).toBe(1);
  });

  it('puts posts ticked Show on Home first, and the next such event on Home', async () => {
    await runSeed();
    const article = await livePost({
      title: 'Shown on Home',
      showOnHome: true,
      publishedAt: new Date('2020-01-01'),
    });
    const event = await livePost({
      title: 'Coming seminar',
      type: 'event',
      categories: ['events'],
      showOnHome: true,
      event: { startsAt: new Date('2099-01-21T07:00:00.000Z'), venue: 'Lagos' },
    });

    const res = await request(app).get('/api/v1/pages/home');

    expectToMatchContract(res, 'get', '/api/v1/pages/{key}');
    expect(res.body.data.latestInsights[0].slug).toBe(article.slug);
    expect(res.body.data.upcomingEvent.slug).toBe(event.slug);
  });

  it('shows picked featured posts and the listing settings on the public page', async () => {
    await runSeed();
    const [first, second] = await Promise.all([
      livePost({ title: 'Picked first' }),
      livePost({ title: 'Picked second' }),
    ]);
    const read = await admin('get', '/pages/insights');
    const saved = await admin('patch', '/pages/insights')
      .set('If-Match', String(read.body.data.revision))
      .send({
        featuredCarousel: { mode: 'pick', posts: [second._id.toString(), first._id.toString()] },
        listing: { pageSize: 18, filters: { category: true, practiceArea: false, search: true } },
      });
    expect(saved.status, JSON.stringify(saved.body)).toBe(200);
    await admin('post', '/pages/insights/publish').send({}).expect(200);

    const res = await request(app).get('/api/v1/pages/insights');

    expectToMatchContract(res, 'get', '/api/v1/pages/{key}');
    expect(res.body.data.featured.map((card: { slug: string }) => card.slug)).toEqual([
      second.slug,
      first.slug,
    ]);
    expect(res.body.data.listing).toEqual({
      pageSize: 18,
      filters: { category: true, practiceArea: false, search: true },
    });
  });
});
