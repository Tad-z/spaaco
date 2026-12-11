/**
 * Limits, defaults and windows used across the API.
 *
 * These are deliberately not environment variables: they are contract-visible
 * numbers (page sizes, upload limits, result counts) that the OpenAPI spec and
 * the frontend already depend on, so changing one is a contract change.
 */

/**
 * The deployed application version, reported by `/health`.
 *
 * Kept here rather than imported from package.json, which sits outside
 * `rootDir` and would not resolve the same way in `dist/`. A unit test asserts
 * the two stay in step.
 */
export const APP_VERSION = '0.1.0';

export const PAGINATION = {
  /** The designs paginate the people and insights grids 9 per page. */
  defaultPageSize: 9,
  maxPageSize: 50,
  /** The admin media library shows a denser grid. */
  mediaPageSize: 24,
  defaultPage: 1,
} as const;

/** The admin bell (ADR-081). */
export const NOTIFICATIONS = {
  /** How long a notification is kept, read or not. */
  ttlDays: 180,
  /** The most people or inboxes one routing entry may name. */
  maxRecipients: 20,
} as const;

/** Redirects (ADR-083). */
export const REDIRECTS = {
  types: [301, 302] as const,
  /** Days of visits kept, and summed as "last 30 days". */
  hitDays: 30,
  /** Hops followed when collapsing a chain, before calling it a loop. */
  maxHops: 10,
} as const;

/** The admin search and link picker (ADR-082). */
export const ADMIN_SEARCH = {
  resultsPerGroup: 5,
  /** The link picker without a query: the first people, the newest insights. */
  defaultTargets: 10,
  /** The link picker with a query. */
  matchedTargets: 20,
} as const;

export const SEARCH = {
  minQueryLength: 2,
  maxQueryLength: 100,
  resultsPerGroup: 5,
} as const;

/** How many related/featured items each surface shows. */
export const CONTENT_LIMITS = {
  relatedInsights: 3,
  // Posts linking to one post: its gallery, its follow-ups (ADR-091).
  linkedFrom: 10,
  /** "Recent Publications" on an attorney's profile and a practice area's page. */
  recentPublications: 6,
  featuredInsights: 3,
  homeLatestInsights: 6,
} as const;

export const UPLOAD_LIMITS = {
  /** CVs: multer memory storage, checked by magic bytes, not extension. */
  cvMaxBytes: 5 * 1024 * 1024,
  cvMimeTypes: [
    'application/pdf',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  ],
  /**
   * Library images (ADR-096). SVG is accepted, but only after an allow-list
   * sanitiser has rewritten it, because a raw SVG can carry scripts (ADR-016).
   */
  imageMaxBytes: 20 * 1024 * 1024,
  imageMimeTypes: ['image/jpeg', 'image/png', 'image/webp', 'image/avif', 'image/svg+xml'],
  /** Library documents: PDFs only, such as the firm profile (ADR-053, ADR-096). */
  documentMaxBytes: 50 * 1024 * 1024,
  documentMimeTypes: ['application/pdf'],
  /**
   * Library videos: MP4 only, for an insight's gallery (ADR-072). The largest
   * limit, so it is also the multipart ceiling for the media routes.
   */
  videoMaxBytes: 50 * 1024 * 1024,
  videoMimeTypes: ['video/mp4'],
  /**
   * A bulk upload (ADR-096): files per request, and the request's whole size,
   * since every file is held in memory until it has been checked. The
   * dashboard sends a bigger selection in several requests.
   */
  bulkMaxFiles: 25,
  bulkMaxBytes: 100 * 1024 * 1024,
  /** JSON bodies. Page documents are the largest thing an editor submits. */
  jsonBodyLimit: '100kb',
} as const;

/** The media library's folders, tags and broken-links report (ADR-096, ADR-097). */
export const MEDIA_LIBRARY = {
  folderNameMax: 80,
  tagMax: 40,
  tagsPerFile: 20,
  /** Ids one bulk "Move to Trash" takes. */
  bulkTrashMax: 500,
  /** External links checked per nightly run, and how. */
  linkCheck: { maxUrls: 300, concurrency: 5, timeoutMs: 8000 },
  /** The nightly report is skipped on boot if the last one is younger than this. */
  reportMinAgeMs: 20 * 60 * 60 * 1000,
} as const;

/** The three responsive widths every image is served at. */
export const IMAGE_SIZES = { sm: 480, md: 960, lg: 1440 } as const;

export const RATE_LIMITS = {
  /** Per IP, per form. */
  forms: { windowMs: 10 * 60 * 1000, max: 5 },
  search: { windowMs: 60 * 1000, max: 60 },
  publicRead: { windowMs: 60 * 1000, max: 300 },
  /** Per IP + email, to slow credential stuffing without locking out a shared NAT. */
  login: { windowMs: 15 * 60 * 1000, max: 5 },
} as const;

export const AUTH = {
  /** Failed logins before the account locks. */
  maxFailedLogins: 10,
  lockoutMs: 15 * 60 * 1000,
  /** Signed CV URLs are deliberately short-lived, and every use is audited. */
  signedUrlTtlSeconds: 5 * 60,
  refreshCookieName: 'spa_refresh',
  refreshCookiePath: '/api/v1/admin/auth',
  /** Account security (ADR-080). */
  deviceCookieName: 'spa_device',
  inviteTtlDays: 7,
  resetTtlMinutes: 30,
  challengeTtlSeconds: 10 * 60,
  maxChallengeAttempts: 5,
  trustedDeviceDays: 30,
  keepSignedInDays: 30,
  sessionHours: 12,
  /** The current password plus this many before it are refused on a change. */
  passwordHistory: 4,
  backupCodeCount: 10,
  totpIssuer: 'SPA Ajibade Admin',
} as const;

export const CACHE = {
  /** In-process LRU for composed pages and /site. */
  ttlMs: 5 * 60 * 1000,
  maxEntries: 200,
  /** Mirrors the Cache-Control header documented in docs/API.md. */
  publicMaxAgeSeconds: 60,
  publicSharedMaxAgeSeconds: 300,
  publicStaleWhileRevalidateSeconds: 600,
} as const;

/** Role rank for the directory's seniority sort (0 is most senior). */
export const ROLE_RANK = {
  managing_partner: 0,
  partner: 1,
  executive: 2,
  associate_partner: 3,
  senior_associate: 4,
  associate: 5,
  trainee_associate: 6,
  // Last until the firm says where consultants sit (ADR-068).
  consultant: 7,
} as const;

/** The firm's founding year, used by the computed "years since founding" stat. */
export const FOUNDED_YEAR = 1967;

/** Prefixes for the reference codes returned by the three public forms. */
export const REFERENCE_PREFIXES = {
  enquiry: 'ENQ',
  message: 'MSG',
  application: 'APP',
  booking: 'BKG',
} as const;

/** Bookings (ADR-111, ADR-112). */
export const BOOKINGS = {
  /** Days one free-slots request may cover. */
  maxSlotDays: 31,
  /** Days one calendar request may cover (a month view with its edges). */
  maxCalendarDays: 62,
  /** Rows in one CSV export. */
  maxExportRows: 5000,
  /** Lagos time the day-before reminder goes out. */
  reminderTime: '09:00',
} as const;

/** How long a deleted item stays in Trash before the daily job removes it (ADR-077). */
export const TRASH_RETENTION_DAYS = 30;

/** Messages go to this office until forwarded (M1, ADR-141). */
export const DEFAULT_MESSAGE_OFFICE_SLUG = 'lagos';
