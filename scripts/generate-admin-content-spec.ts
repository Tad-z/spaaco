#!/usr/bin/env tsx
/**
 * Generates the admin content paths and write schemas in `openapi/openapi.yaml`.
 *
 * The content collections are served by one CRUD factory, but the
 * *contract* lists them explicitly: the dashboard needs a concrete request and
 * response type per collection, not a union it has to narrow (ADR-033). Writing
 * 63 operations by hand would guarantee they drift, so they are generated from
 * one template instead.
 *
 * The source of truth is the hand-written `<Name>Admin` schema for each
 * collection. `<Name>Create` and `<Name>Update` are derived from it by dropping
 * the read-only fields, so an admin GET body really is a valid write body — the
 * two cannot disagree, because one is computed from the other.
 *
 * Run with `npm run spec:gen`, then `npm run types:gen`. It rewrites only the
 * regions between the BEGIN/END markers and is idempotent.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join, resolve } from 'node:path';
import { parse, stringify } from 'yaml';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SPEC = join(ROOT, 'openapi', 'openapi.yaml');
const FIXTURES = join(ROOT, 'fixtures', 'responses');

const PATH_BEGIN = '  # --- BEGIN GENERATED admin content paths (npm run spec:gen) ---';
const PATH_END = '  # --- END GENERATED admin content paths ---';
const SCHEMA_BEGIN = '    # --- BEGIN GENERATED admin content schemas (npm run spec:gen) ---';
const SCHEMA_END = '    # --- END GENERATED admin content schemas ---';

/** Fields the server owns. They appear in a read, never in a write. */
const READ_ONLY = [
  'id',
  'status',
  'publishedAt',
  'order',
  'revision',
  'createdAt',
  'updatedAt',
  'legacy',
  // Set by the leaver action (ADR-087) and computed from the closing rule (ADR-088).
  'leftAt',
  'closed',
  // The review workflow's state, changed only by its own actions (ADR-093).
  'review',
  // Counted on read (ADR-133).
  'taggedPosts',
  'draftState',
  '_expanded',
] as const;

interface CollectionSpec {
  /** URL segment, and the key used everywhere else. */
  readonly slug: string;
  /** PascalCase stem of the `<Name>Admin` schema. */
  readonly name: string;
  /** Singular noun, for prose. */
  readonly label: string;
  /** Plural noun, for prose. */
  readonly plural: string;
  /** Fields a create must supply. Everything else is optional. */
  readonly requiredOnCreate: readonly string[];
  /** One sentence about what makes this collection different. */
  readonly note?: string;
  /**
   * The collection-specific half of the example fixture, in real copy from
   * docs/SEED_CONTENT.md. The read-only fields are added by the generator, so
   * a sample cannot disagree with the schema about them.
   */
  readonly sample: Json;
  /** Previews for any ids the sample references. */
  readonly expanded?: Json;
  /**
   * Fields a write accepts that a read never returns, such as `legacyImport`
   * (ADR-059). Added to `<Name>Create` and `<Name>Update` only.
   */
  readonly writeOnly?: Json;
  /** Extra list filters, as `components.parameters` names. */
  readonly listParams?: readonly string[];
}

const MEDIA_ID = '665f00000000000000000101';
const PERSON_ID = '665f00000000000000000102';
const INDUSTRY_ID = '665f00000000000000000103';
const DIRECTORY_ID = '665f00000000000000000104';
const CAUSE_ID = '665f00000000000000000105';
const PARTNER_ID = '665f00000000000000000106';

const MEDIA_PREVIEW = {
  [MEDIA_ID]: {
    kind: 'media',
    url: 'https://placehold.co/1200x900?text=Example',
    alt: 'A placeholder image, replaced when the firm uploads the real one',
  },
};

const PERSON_PREVIEW = {
  [PERSON_ID]: { kind: 'person', displayName: 'Dr. Babatunde Ajibade, SAN' },
};

const COLLECTIONS: readonly CollectionSpec[] = [
  {
    slug: 'practice-areas',
    name: 'PracticeArea',
    label: 'practice area',
    plural: 'practice areas',
    requiredOnCreate: ['title'],
    note:
      'The Home tab bar uses `homeOrder`, which differs from the page order. `summary`, ' +
      '`homeSummary` and `heroIntro` are three different texts: the grid card, the Home card and ' +
      'the detail hero. A create needs only `title`: what it leaves out comes from the ' +
      'practice-area template (ADR-086), `shortLabel` from the title and the Home and hero ' +
      'texts from `summary`.',
    sample: {
      title: 'Tax',
      shortLabel: 'Tax',
      summary:
        'When a business needs to understand or meet its tax obligations, the firm advises on compliance and represents clients in disputes with tax authorities, protecting their financial position along the way.',
      homeSummary:
        'When a business needs to understand or meet its tax obligations, the firm advises on compliance and represents clients in disputes with tax authorities, protecting their financial position along the way.',
      heroIntro:
        'When a business needs to understand or meet its tax obligations, the firm advises on compliance and represents clients in disputes with tax authorities, protecting their financial position along the way.',
      image: MEDIA_ID,
      heroImages: [MEDIA_ID],
      overview:
        'Our Tax practice advises businesses on compliance with Nigerian tax law and represents clients in disputes with tax authorities. We work alongside our Corporate Finance and Dispute Resolution teams where tax issues intersect with transactions or litigation.',
      coreServices: [
        {
          title: 'Tax Advisory',
          description:
            'Advising businesses on compliance with Nigerian tax obligations and regulatory requirements.',
          icon: 'scales',
        },
      ],
      approach: {
        text: 'We treat tax as something that touches nearly every transaction, not a standalone concern. That means working closely with our other practice groups so tax exposure is addressed early, not discovered late.',
        points: ['Advisory across compliance, disputes, and transactions'],
      },
      industries: [INDUSTRY_ID],
      lead: PERSON_ID,
      keyContacts: [PERSON_ID],
      pinnedPublications: [],
      featuredOnHome: true,
      homeOrder: 6,
      showInFooter: true,
      seo: { title: null, description: null },
    },
    expanded: { ...MEDIA_PREVIEW, ...PERSON_PREVIEW },
  },
  {
    slug: 'people',
    name: 'Person',
    label: 'attorney',
    plural: 'attorneys',
    requiredOnCreate: ['firstName', 'lastName', 'role'],
    note: '`email` is public: it is shown on the profile and on the practice-lead card.',
    sample: {
      honorific: 'Dr.',
      firstName: 'Babatunde',
      lastName: 'Ajibade',
      postNominals: 'SAN',
      role: 'managing_partner',
      jobTitle: null,
      photo: MEDIA_ID,
      linkedinUrl: null,
      instagramUrl: null,
      email: null,
      cardBio:
        "A well-regarded authority in international arbitration, bringing decades of experience to the firm's most complex disputes.",
      bio: null,
      quote: 'law is a profession, not an occupation.',
      primaryPracticeArea: null,
      practiceAreas: [],
      education: { intro: null, entries: [] },
      memberships: ['Nigerian Bar Association (NBA)'],
      publications: [],
      recognition: [],
      office: null,
      featuredInLeadership: true,
      leftAt: null,
      legacy: null,
    },
    expanded: MEDIA_PREVIEW,
    writeOnly: { legacyImport: { $ref: '#/components/schemas/LegacyImportWrite' } },
  },
  {
    slug: 'insights',
    name: 'Insight',
    label: 'insight',
    plural: 'insights',
    requiredOnCreate: ['title', 'categories'],
    listParams: [
      'InsightCategory',
      'AdminInsightReview',
      'AdminInsightScheduled',
      'AdminInsightPracticeArea',
      'AdminInsightTopic',
      'AdminInsightUntagged',
    ],
    note:
      "A null `author` means the firm wrote it. `type` decides the post's fields and sets " +
      '`format` (ADR-091); without `type`, `format` alone gives an article or a video. ' +
      '`videoUrl` is required on a video. At most one of `externalUrl` and `document` may be ' +
      'set, except on an external publication, and at most one of `author` and `authorName`. ' +
      '`authorPhoto` is set only with `authorName`.',
    sample: {
      title: 'Regulatory Update On The 2026 Supreme Court Practice Directions',
      excerpt: null,
      body: '<p>[PENDING FROM FIRM]</p>',
      format: 'article',
      videoUrl: null,
      type: 'regulatory_update',
      event: null,
      linkedPerson: null,
      linkedPost: null,
      newsletter: null,
      publication: null,
      seo: { title: null, description: null, ogImage: null },
      review: null,
      categories: ['regulatory_updates'],
      practiceAreas: [],
      topics: [],
      author: null,
      authorName: null,
      authorPhoto: null,
      coAuthors: [],
      coverImage: MEDIA_ID,
      gallery: [],
      externalUrl: null,
      document: null,
      featured: false,
      showOnHome: false,
      legacy: null,
    },
    expanded: MEDIA_PREVIEW,
    writeOnly: {
      publishedAt: {
        type: ['string', 'null'],
        format: 'date-time',
        description:
          'The date the insight shows, such as the day a story happened (ADR-073). Only an ' +
          'administrator may change it; another role may send it back unchanged, as a GET ' +
          'returned it, but a different value is a 403. Publishing keeps a date set here. Null ' +
          'is accepted only where the stored date is already null: a date cannot be cleared.',
      },
      legacyImport: { $ref: '#/components/schemas/InsightLegacyImportWrite' },
    },
  },
  {
    slug: 'offices',
    name: 'Office',
    label: 'office',
    plural: 'offices',
    requiredOnCreate: ['name', 'address', 'hours'],
    note: '`location` is GeoJSON `[longitude, latitude]`, the reverse of how people say it.',
    sample: {
      name: 'Lagos',
      address: 'Suite 201, SPAACO House, 27A Macarthy Street, Onikan',
      hours: '8:00 AM to 4:00 PM, Monday to Friday',
      location: null,
      directionsUrl: null,
      phone: null,
      email: null,
      photo: MEDIA_ID,
    },
    expanded: MEDIA_PREVIEW,
  },
  {
    slug: 'recognition-directories',
    name: 'RecognitionDirectory',
    label: 'recognition directory',
    plural: 'recognition directories',
    requiredOnCreate: ['name'],
    note: 'Each directory has its own page, `GET /recognitions/{slug}`, listing its awards.',
    sample: {
      name: 'IFLR 1000',
      logo: MEDIA_ID,
      heroSubtitle:
        "Recognized by one of the legal industry's leading directories for the quality and consistency of our work.",
      heroImages: [MEDIA_ID],
    },
    expanded: MEDIA_PREVIEW,
  },
  {
    slug: 'awards',
    name: 'Award',
    label: 'award',
    plural: 'awards',
    requiredOnCreate: ['directory', 'title', 'year'],
    note:
      '`featuredOnHome` puts the badge in the Home Recognition band. `awardedTo` is a ' +
      'person, or null for the firm (ADR-134).',
    sample: {
      directory: DIRECTORY_ID,
      title: 'IFLR1000: Recommended Firm',
      year: 2024,
      badge: MEDIA_ID,
      featuredOnHome: true,
      awardedTo: null,
    },
    expanded: MEDIA_PREVIEW,
  },
  {
    slug: 'industries',
    name: 'Industry',
    label: 'industry',
    plural: 'industries',
    requiredOnCreate: ['name'],
    note: 'The shared list practice areas pick their industries from.',
    sample: { name: 'Financial Services' },
  },
  {
    slug: 'faqs',
    name: 'Faq',
    label: 'FAQ',
    plural: 'FAQs',
    requiredOnCreate: ['question', 'answer'],
    note: '`showOn` picks the pages that show it; null shows it on every page with FAQs.',
    sample: {
      question: 'What types of matters does the firm handle?',
      answer:
        '<p>The firm provides expert advice on a wide range of legal matters including dispute resolution and arbitration, corporate finance and capital markets, real estate and succession planning, energy and natural resources, intellectual property rights, data protection regulations, and tax law.</p>',
      showOn: ['home', 'practice-areas'],
    },
  },
  {
    slug: 'jobs',
    name: 'Job',
    label: 'job',
    plural: 'jobs',
    requiredOnCreate: ['title', 'description', 'employmentType'],
    note: 'A vacancy leaves the public API when `isOpen` is false or, with `autoClose`, after 23:59 WAT on its `closingDate`.',
    sample: {
      title: 'Associate',
      practiceArea: null,
      description: '<p>We are looking for an Associate to join our Corporate Finance practice.</p>',
      requirements: null,
      experience: '2\u20134 years experience',
      employmentType: 'full_time',
      workMode: 'hybrid',
      office: null,
      closingDate: null,
      autoClose: true,
      isOpen: true,
      closed: false,
      applyBy: 'email',
      applyEmail: null,
      applySubject: null,
      applyUrl: null,
    },
  },
  {
    slug: 'custom-pages',
    name: 'CustomPage',
    label: 'custom page',
    plural: 'custom pages',
    requiredOnCreate: ['name'],
    note:
      'Served at `/{slug}` and built from the section library (ADR-103). A create without ' +
      '`sections` starts from its `template`. Unpublish with a redirect choice is ' +
      '`POST /admin/content/custom-pages/{id}/archive`.',
    sample: {
      name: '19th Annual Business Luncheon',
      template: 'landing',
      menuPlacement: 'dropdown',
      menuParent: '/insights',
      sections: [
        {
          type: 'hero',
          hidden: false,
          title: '19th Annual Business Luncheon',
          text: null,
          image: MEDIA_ID,
          primaryButton: { label: 'Register', href: 'action:mandate', kind: 'action' },
          secondaryButton: null,
        },
        {
          type: 'speakers',
          hidden: false,
          heading: 'Speakers',
          speakers: [{ person: PERSON_ID, name: null, role: null, photo: null }],
        },
      ],
      seo: { title: null, description: null, ogImage: null },
    },
    expanded: { ...MEDIA_PREVIEW, ...PERSON_PREVIEW },
  },
  {
    slug: 'stories',
    name: 'Story',
    label: 'story',
    plural: 'Responsible Business stories',
    requiredOnCreate: ['title'],
    listParams: ['AdminStoryCause', 'AdminStoryPartner', 'AdminStoryYear'],
    note:
      'Each story is a page at `/responsible-business/{slug}` (ADR-121); renaming it redirects ' +
      'the old address. Impact figures with the same label add up to the page totals.',
    sample: {
      title: 'Lagos Food Bank outreach',
      startDate: '2024-12-06',
      endDate: null,
      location: 'Lagos',
      causes: [CAUSE_ID],
      coverImage: MEDIA_ID,
      summary: '[PENDING FROM FIRM]',
      body: '<p>[PENDING FROM FIRM]</p>',
      gallery: [{ image: MEDIA_ID, caption: null }],
      videos: [],
      links: [{ label: 'Visit Website', url: 'https://lagosfoodbank.org' }],
      partners: [PARTNER_ID],
      impact: [],
      people: [PERSON_ID],
      downloads: [],
      seo: { title: null, description: null, ogImage: null },
    },
    expanded: { ...MEDIA_PREVIEW, ...PERSON_PREVIEW },
  },
  {
    slug: 'causes',
    name: 'Cause',
    label: 'cause',
    plural: 'causes',
    requiredOnCreate: ['name'],
    note: 'Causes filter the stories on Responsible Business; a story can have several.',
    sample: { name: 'Food security', icon: null, description: '[PENDING FROM FIRM]' },
  },
  {
    slug: 'partners',
    name: 'Partner',
    label: 'partner',
    plural: 'partners',
    requiredOnCreate: ['name'],
    note: 'Logos show in the Responsible Business partners strip, each linking to the website.',
    sample: {
      name: 'Lagos Food Bank Initiative',
      logo: null,
      website: 'https://lagosfoodbank.org',
      description: null,
    },
  },
  {
    slug: 'pro-bono',
    name: 'ProBonoHighlight',
    label: 'pro bono highlight',
    plural: 'pro bono highlights',
    requiredOnCreate: ['title', 'summary', 'year'],
    note:
      'Clients are never named: a title, summary or beneficiary that looks like a name is a ' +
      '400 naming what was found (ADR-122).',
    sample: {
      title: '[PENDING FROM FIRM]',
      practiceArea: null,
      summary: '[PENDING FROM FIRM]',
      beneficiary: null,
      year: 2026,
    },
  },
];

type Json = Record<string, unknown>;

const ref = (name: string): Json => ({ $ref: `#/components/schemas/${name}` });
const paramRef = (name: string): Json => ({ $ref: `#/components/parameters/${name}` });
const responseRef = (name: string): Json => ({ $ref: `#/components/responses/${name}` });

const errors = (...codes: readonly ('400' | '401' | '403' | '404' | '409' | '428')[]): Json => {
  const map: Record<string, string> = {
    '400': 'ValidationError',
    '401': 'Unauthenticated',
    '403': 'Forbidden',
    '404': 'NotFound',
    '409': 'Conflict',
    '428': 'PreconditionRequired',
  };
  const out: Json = {};
  for (const code of codes) out[code] = responseRef(map[code] ?? 'InternalError');
  out['500'] = responseRef('InternalError');
  return out;
};

const jsonBody = (schema: Json): Json => ({
  content: { 'application/json': { schema } },
});

const dataOf = (schema: Json): Json => ({
  type: 'object',
  additionalProperties: false,
  required: ['data'],
  properties: { data: schema },
});

/** Strip the server-owned fields from a read schema to get a write schema. */
function writeSchemas(admin: Json, collection: CollectionSpec): { create: Json; update: Json } {
  const readOnly = new Set<string>(READ_ONLY);
  // A write-only field may share a read-only one's name — an insight's
  // `publishedAt` is writable by an admin (ADR-073) — so only the read
  // schema's fields are filtered.
  const properties = {
    ...Object.fromEntries(
      Object.entries(admin.properties as Json).filter(([key]) => !readOnly.has(key))
    ),
    ...collection.writeOnly,
  };

  const create: Json = {
    type: 'object',
    additionalProperties: false,
    required: [...collection.requiredOnCreate],
    description:
      `Creates a ${collection.label}. This is the editable shape without the ` +
      'server-owned fields, so what a GET returns can be sent straight back.',
    properties,
  };

  const update: Json = {
    type: 'object',
    additionalProperties: false,
    minProperties: 1,
    description: `Any subset of the ${collection.label} fields. Requires \`If-Match\`.`,
    properties,
  };

  return { create, update };
}

function pathsFor(collection: CollectionSpec): Json {
  const { slug, name, label, plural } = collection;
  const admin = ref(`${name}Admin`);
  const tag = 'Admin content';
  const security = [{ bearerAuth: [] }];
  const note = collection.note === undefined ? '' : `\n\n${collection.note}`;

  const example = (fixture: string): Json => ({
    examples: { [slug]: { value: { $ref: `../fixtures/responses/${fixture}` } } },
  });

  const itemResponse = (description: string): Json => ({
    description,
    content: {
      'application/json': { schema: dataOf(admin), ...example(`admin.${slug}.detail.json`) },
    },
  });

  return {
    [`/api/v1/admin/content/${slug}`]: {
      get: {
        tags: [tag],
        operationId: `list${name}Admin`,
        summary: `List ${plural}`,
        description: `Every status, not just published.${note}`,
        security,
        parameters: [
          paramRef('AdminStatus'),
          ...(collection.listParams ?? []).map(paramRef),
          paramRef('AdminSearch'),
          paramRef('Page'),
          paramRef('PageSize'),
        ],
        responses: {
          '200': {
            description: `A page of ${plural} in their editable shape.`,
            content: {
              'application/json': {
                schema: {
                  type: 'object',
                  additionalProperties: false,
                  required: ['data', 'meta'],
                  properties: {
                    data: { type: 'array', items: admin },
                    meta: ref('PaginationMeta'),
                  },
                },
                ...example(`admin.${slug}.list.json`),
              },
            },
          },
          ...errors('400', '401', '403'),
        },
      },
      post: {
        tags: [tag],
        operationId: `create${name}`,
        summary: `Create a ${label}`,
        description: `A slug is generated when none is given.${note}`,
        security,
        requestBody: { required: true, ...jsonBody(ref(`${name}Create`)) },
        responses: {
          '201': itemResponse(`The created ${label}.`),
          ...errors('400', '401', '403', '409'),
        },
      },
    },

    [`/api/v1/admin/content/${slug}/reorder`]: {
      patch: {
        tags: [tag],
        operationId: `reorder${name}`,
        summary: `Reorder ${plural}`,
        description: 'Sets `order` from each id’s position. Ids not listed keep their order.',
        security,
        requestBody: { required: true, ...jsonBody(ref('ReorderRequest')) },
        responses: {
          '204': { description: 'Reordered.' },
          ...errors('400', '401', '403', '404'),
        },
      },
    },

    [`/api/v1/admin/content/${slug}/{id}`]: {
      parameters: [paramRef('ObjectId')],
      get: {
        tags: [tag],
        operationId: `get${name}Admin`,
        summary: `Get one ${label} in its editable shape`,
        description:
          'References stay as ids, exactly as they must be sent back. `_expanded` ' +
          'previews each one so the dashboard can render thumbnails without extra ' +
          `calls; it is rejected on write (ADR-014).${note}`,
        security,
        responses: {
          '200': itemResponse(`The ${label}.`),
          ...errors('400', '401', '403', '404'),
        },
      },
      patch: {
        tags: [tag],
        operationId: `update${name}`,
        summary: `Update a ${label}`,
        description:
          'Requires `If-Match` carrying the revision read. A stale revision returns ' +
          '409 with the current one, so two editors cannot silently overwrite each ' +
          'other (ADR-015). Once the item is live, this saves a draft and the site is ' +
          'unchanged until `publish` (ADR-075).',
        security,
        parameters: [paramRef('IfMatch')],
        requestBody: { required: true, ...jsonBody(ref(`${name}Update`)) },
        responses: {
          '200': itemResponse(`The updated ${label}.`),
          ...errors('400', '401', '403', '404', '409', '428'),
        },
      },
      delete: {
        tags: [tag],
        operationId: `delete${name}`,
        summary: `Delete a ${label}`,
        description:
          'Refused with 409 when something still references it, listing what, so the ' +
          'dashboard can show where it is still used. Otherwise it moves to Trash, with ' +
          'any unpublished changes, for 30 days (ADR-077).',
        security,
        responses: {
          '204': { description: 'Moved to Trash.' },
          ...errors('400', '401', '403', '404', '409'),
        },
      },
    },

    [`/api/v1/admin/content/${slug}/{id}/publish`]: {
      post: {
        tags: [tag],
        operationId: `publish${name}`,
        summary: `Publish a ${label}, now or at a time`,
        description:
          'Puts a draft item live, or applies the saved changes to a live one, and ' +
          'revalidates the frontend (ADR-075). With `at` in the future it is scheduled ' +
          'instead and goes live within a minute of that time. Stamps `publishedAt` on ' +
          'first publish only, so republishing keeps the date. A live item with no ' +
          'saved changes has nothing to publish: 409.',
        security,
        parameters: [paramRef('ObjectId')],
        requestBody: { required: false, ...jsonBody(ref('PublishRequest')) },
        responses: {
          '200': itemResponse(`The published ${label}.`),
          ...errors('400', '401', '403', '404', '409'),
        },
      },
    },

    [`/api/v1/admin/content/${slug}/{id}/draft`]: {
      delete: {
        tags: [tag],
        operationId: `discard${name}Draft`,
        summary: `Discard a ${label}'s unpublished changes`,
        description:
          'Drops the saved changes, and any schedule with them. The live version is unchanged.',
        security,
        parameters: [paramRef('ObjectId')],
        responses: {
          '200': itemResponse(`The ${label}, as live.`),
          ...errors('400', '401', '403', '404'),
        },
      },
    },

    // Only a post's schedule can be cancelled (I4-3, ADR-132).
    ...(slug === 'insights'
      ? {
          [`/api/v1/admin/content/${slug}/{id}/schedule`]: {
            delete: {
              tags: [tag],
              operationId: `cancel${name}Schedule`,
              summary: `Cancel a ${label}'s scheduled publish`,
              description:
                'Keeps the saved changes; they simply no longer go live by themselves. ' +
                'Publishing again with another `at` changes the time.',
              security,
              parameters: [paramRef('ObjectId')],
              responses: {
                '200': itemResponse(`The ${label}.`),
                ...errors('400', '401', '403', '404'),
              },
            },
          },
        }
      : {}),

    // Version history (ADR-076).
    [`/api/v1/admin/content/${slug}/{id}/versions`]: {
      parameters: [paramRef('ObjectId')],
      get: {
        tags: [tag],
        operationId: `list${name}Versions`,
        summary: `List the published versions of a ${label}`,
        description:
          'One entry per publish, newest first, without the content (ADR-076). Fetch two ' +
          'with `GET …/versions/{number}` to compare them. History is never public.',
        security,
        parameters: [paramRef('Page'), paramRef('PageSize')],
        responses: {
          '200': responseRef('AdminVersionList'),
          ...errors('400', '401', '403', '404'),
        },
      },
    },

    [`/api/v1/admin/content/${slug}/{id}/versions/{number}`]: {
      parameters: [paramRef('ObjectId'), paramRef('VersionNumber')],
      get: {
        tags: [tag],
        operationId: `get${name}Version`,
        summary: `Get one published version of a ${label}`,
        description:
          'The version as it was published, in the editable shape an admin GET returns, ' +
          'so two can be compared field by field (ADR-076).',
        security,
        responses: {
          '200': {
            description: 'The version.',
            content: {
              'application/json': {
                schema: dataOf(ref(`${name}Version`)),
                ...example(`admin.${slug}.version.json`),
              },
            },
          },
          ...errors('400', '401', '403', '404'),
        },
      },
    },

    [`/api/v1/admin/content/${slug}/{id}/versions/{number}/restore`]: {
      parameters: [paramRef('ObjectId'), paramRef('VersionNumber')],
      post: {
        tags: [tag],
        operationId: `restore${name}Version`,
        summary: `Restore a published version of a ${label}`,
        description:
          "Puts the version's content back through the same validation as an edit and " +
          'publishes it at once, which adds a new version noted "Restored version N" ' +
          '(ADR-076, ADR-132: the design offers only Restore and publish). The slug and ' +
          'the date are kept as they are now. History is never changed.',
        security,
        responses: {
          '200': itemResponse(`The ${label}, with the version restored.`),
          ...errors('400', '401', '403', '404', '409'),
        },
      },
    },

    [`/api/v1/admin/content/${slug}/{id}/unpublish`]: {
      post: {
        tags: [tag],
        operationId: `unpublish${name}`,
        summary: `Unpublish a ${label}`,
        description: 'Returns it to draft. The original `publishedAt` is kept.',
        security,
        parameters: [paramRef('ObjectId')],
        responses: {
          '200': itemResponse(`The unpublished ${label}.`),
          ...errors('400', '401', '403', '404'),
        },
      },
    },
  };
}

/**
 * The example fixture for a collection: the sample plus the read-only fields
 * the server owns, so it validates against the schema it illustrates.
 */
function fixtureFor(collection: CollectionSpec): Json {
  return {
    id: '665f1a2b3c4d5e6f70819293',
    slug: collection.slug === 'faqs' ? 'what-types-of-matters' : 'example',
    status: 'published',
    publishedAt: '2026-06-01T00:00:00.000Z',
    order: 0,
    revision: 3,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-06-01T00:00:00.000Z',
    ...collection.sample,
    draftState: { hasDraft: false, savedAt: null, savedBy: null, scheduledFor: null },
    _expanded: collection.expanded ?? {},
  };
}

/** The history half of a version fixture (ADR-076). */
const VERSION_SAMPLE = {
  number: 2,
  publishedAt: '2026-11-20T14:05:00.000Z',
  publishedBy: { id: '665f00000000000000000120', username: 'comms', name: 'Ada [Surname]' },
  note: 'Summary reworded',
};

/** One published version of an item: who, when, the note, and the content as published. */
function versionSchema(collection: CollectionSpec): Json {
  return {
    type: 'object',
    additionalProperties: false,
    required: ['number', 'publishedAt', 'publishedBy', 'note', 'data'],
    description: `One publish of a ${collection.label}, with its content as published (ADR-076).`,
    properties: {
      number: { type: 'integer', minimum: 1 },
      publishedAt: { type: 'string', format: 'date-time' },
      publishedBy: { oneOf: [ref('AuditActor'), { type: 'null' }] },
      note: { type: ['string', 'null'] },
      data: ref(`${collection.name}Admin`),
    },
  };
}

/** Render a YAML fragment at a given indent, without a document wrapper. */
function fragment(value: Json, indentSpaces: number): string {
  const body = stringify(value, { lineWidth: 0, indent: 2 });
  const pad = ' '.repeat(indentSpaces);

  return body
    .split('\n')
    .map((line) => (line === '' ? '' : pad + line))
    .join('\n')
    .replace(/\n+$/, '\n');
}

function replaceRegion(source: string, begin: string, end: string, body: string): string {
  const from = source.indexOf(begin);
  const to = source.indexOf(end);

  if (from === -1 || to === -1) {
    throw new Error(`Could not find the generated region markers:\n${begin}\n${end}`);
  }

  return `${source.slice(0, from)}${begin}\n${body}${source.slice(to)}`;
}

function main(): void {
  const original = readFileSync(SPEC, 'utf8');
  const spec = parse(original) as { components: { schemas: Record<string, Json> } };

  const pathEntries: Json = {};
  const schemaEntries: Json = {};
  const fixtures = new Map<string, Json>();

  for (const collection of COLLECTIONS) {
    const adminSchema = spec.components.schemas[`${collection.name}Admin`];
    if (adminSchema === undefined) {
      throw new Error(
        `openapi.yaml has no ${collection.name}Admin schema. The write schemas are ` +
          'derived from it, so it must be written by hand first.'
      );
    }

    Object.assign(pathEntries, pathsFor(collection));

    // Fixtures are emitted from the same table as the paths, so Prism serves
    // realistic data for every admin endpoint and the two cannot drift.
    const item = fixtureFor(collection);
    fixtures.set(`admin.${collection.slug}.detail.json`, { data: item });
    fixtures.set(`admin.${collection.slug}.list.json`, {
      data: [item],
      meta: { page: 1, pageSize: 9, total: 1, totalPages: 1 },
    });

    fixtures.set(`admin.${collection.slug}.version.json`, {
      data: { ...VERSION_SAMPLE, data: item },
    });

    const { create, update } = writeSchemas(adminSchema, collection);
    schemaEntries[`${collection.name}Create`] = create;
    schemaEntries[`${collection.name}Update`] = update;
    schemaEntries[`${collection.name}Version`] = versionSchema(collection);
  }

  // Build the whole document in memory, then write once: a failure partway
  // through must not leave the spec truncated.
  let next = replaceRegion(original, PATH_BEGIN, PATH_END, fragment(pathEntries, 2));
  next = replaceRegion(next, SCHEMA_BEGIN, SCHEMA_END, fragment(schemaEntries, 4));

  writeFileSync(SPEC, next, 'utf8');

  for (const [name, body] of fixtures) {
    writeFileSync(join(FIXTURES, name), `${JSON.stringify(body, null, 2)}\n`, 'utf8');
  }

  const operations = Object.values(pathEntries).reduce<number>((total, item) => {
    const methods = Object.keys(item as Json).filter((key) => key !== 'parameters');
    return total + methods.length;
  }, 0);

  process.stdout.write(
    `Generated ${String(Object.keys(pathEntries).length)} paths ` +
      `(${String(operations)} operations) and ` +
      `${String(Object.keys(schemaEntries).length)} write schemas and ` +
      `${String(fixtures.size)} fixtures ` +
      `for ${String(COLLECTIONS.length)} collections.\n`
  );
}

main();
