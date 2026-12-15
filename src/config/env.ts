import { z } from 'zod';

/**
 * The only module that reads `process.env` (enforced by ESLint).
 *
 * Everything else imports the frozen `config` object, so configuration is
 * validated exactly once, at startup, and a missing or malformed variable is a
 * readable crash rather than an `undefined` surfacing somewhere far away.
 */

const NODE_ENVS = ['development', 'test', 'staging', 'production'] as const;
const LOG_LEVELS = ['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'] as const;

/**
 * Placeholder values shipped in `.env.example`. They are fine for local work and
 * must never reach a deployed environment, so production rejects them by name.
 */
const PLACEHOLDER_SECRETS = new Set([
  'change-me',
  'change-me-change-me-change-me-32',
  '0'.repeat(64),
]);

/** Trim, then treat an empty string as "not set" so a blank `.env` line is absent, not "". */
const optionalString = z
  .string()
  .trim()
  .transform((value) => (value === '' ? undefined : value))
  .optional();

const commaSeparated = z
  .string()
  .trim()
  .transform((value) =>
    value
      .split(',')
      .map((part) => part.trim())
      .filter((part) => part !== '')
  );

const envSchema = z.object({
  // --- runtime ---
  NODE_ENV: z.enum(NODE_ENVS).default('development'),
  PORT: z.coerce.number().int().positive().max(65535).default(4000),
  API_BASE_URL: z.string().url().default('http://localhost:4000'),
  /**
   * How many reverse proxies sit in front of this API.
   *
   * It decides whether `req.ip` is the real client or an `X-Forwarded-For`
   * value the caller chose. Too high and every per-IP rate limit is bypassable
   * by rotating the header, and `ipHash` — the only abuse-investigation handle
   * the NDPA design keeps — is poisoned at will. Too low and the limits apply
   * to the load balancer instead of the visitor.
   */
  TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(5).default(1),
  CORS_ORIGINS: commaSeparated.default('http://localhost:3000,http://localhost:3001'),

  // --- database ---
  MONGODB_URI: z.string().trim().min(1, 'MONGODB_URI is required'),

  // --- auth ---
  JWT_ACCESS_SECRET: z.string().min(32, 'JWT_ACCESS_SECRET must be at least 32 characters'),
  JWT_ACCESS_TTL: z.string().trim().min(1).default('15m'),
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().positive().max(365).default(14),
  ENCRYPTION_KEY: z
    .string()
    .trim()
    .regex(/^[0-9a-f]{64}$/i, 'ENCRYPTION_KEY must be 64 hex characters (32 bytes)'),
  IP_HASH_SALT: z.string().min(16, 'IP_HASH_SALT must be at least 16 characters'),

  // --- the four role accounts (ADR-043) ---
  //
  // One password per role, read at first boot. An account whose variable is
  // unset is not created; nothing here is ever defaulted, because an account
  // with a password nobody chose is an account nobody knows is there.
  ADMIN_PASSWORD: optionalString,
  EDITOR_PASSWORD: optionalString,
  HR_PASSWORD: optionalString,
  BIZDEV_PASSWORD: optionalString,

  // --- integration drivers ---
  STORAGE_PUBLIC_DRIVER: z.enum(['local', 'cloudinary']).default('local'),
  /** Where the local image driver writes. Served at /uploads outside production. */
  UPLOAD_DIR: z.string().trim().min(1).default('./.uploads'),
  STORAGE_PRIVATE_DRIVER: z.enum(['local', 's3']).default('local'),
  /** Where the local private driver writes CVs. Never served statically. */
  PRIVATE_UPLOAD_DIR: z.string().trim().min(1).default('./.private-uploads'),
  // No SMTP driver: see ADR-036. Resend is an HTTP API, so it needs no
  // mail-transport dependency.
  MAILER_DRIVER: z.enum(['log', 'resend']).default('log'),
  CAPTCHA_DRIVER: z.enum(['noop', 'turnstile']).default('noop'),
  VIRUS_SCAN_DRIVER: z.enum(['noop', 'clamav']).default('noop'),
  /**
   * Accept CV uploads with no malware scan in production.
   *
   * Off by default, because the dashboard reports a CV as clean and somebody
   * at the firm opens it on their own machine. Turning it on is a decision the
   * firm takes knowingly; the API says so on every start.
   */
  ALLOW_UNSCANNED_UPLOADS: z
    .enum(['true', 'false'])
    .default('false')
    .transform((value) => value === 'true'),
  REVALIDATE_DRIVER: z.enum(['noop', 'http']).default('noop'),

  // --- integration credentials (each required only by its own driver) ---
  CLOUDINARY_URL: optionalString,
  S3_BUCKET_PRIVATE: optionalString,
  S3_REGION: optionalString,
  S3_ACCESS_KEY_ID: optionalString,
  S3_SECRET_ACCESS_KEY: optionalString,
  /**
   * Set for an S3-compatible provider that is not AWS (Cloudflare R2 and the
   * like); left unset, the driver talks to AWS. A URL rather than a hostname,
   * since that is the form every provider documents.
   */
  S3_ENDPOINT: optionalString.refine(
    (value) => value === undefined || /^https:\/\/[^/\s]+\/?$/.test(value),
    'S3_ENDPOINT must be an https origin, with no path'
  ),
  RESEND_API_KEY: optionalString,
  MAIL_FROM: z.string().trim().min(1).default('SPA Ajibade & Co. <no-reply@spaajibade.com>'),
  TURNSTILE_SECRET_KEY: optionalString,
  CLAMAV_HOST: optionalString,
  CLAMAV_PORT: z.coerce.number().int().positive().max(65535).default(3310),
  FRONTEND_REVALIDATE_URL: optionalString,
  FRONTEND_REVALIDATE_SECRET: optionalString,

  // --- notifications and retention ---
  //
  // No NOTIFY_* addresses: a form's notification goes to the inbox of the role
  // that handles it, read from that account's profile (ADR-043).
  ADMIN_DASHBOARD_URL: z.string().url().default('http://localhost:3001'),
  /**
   * `true` when the dashboard is on another site than the API (e.g. Vercel and
   * onrender.com): the refresh cookie becomes `SameSite=None; Secure`, and only
   * localhost and ADMIN_DASHBOARD_URL's origin may refresh (ADR-145).
   */
  COOKIE_CROSS_SITE: z
    .enum(['true', 'false'])
    .default('false')
    .transform((value) => value === 'true'),
  RETENTION_ENQUIRY_DAYS: z.coerce.number().int().positive().max(3650).default(730),
  RETENTION_APPLICATION_DAYS: z.coerce.number().int().positive().max(3650).default(365),

  // --- observability ---
  LOG_LEVEL: z.enum(LOG_LEVELS).default('info'),
});

/** Each driver that needs credentials, and the variables it cannot run without. */
const DRIVER_REQUIREMENTS = [
  { field: 'STORAGE_PUBLIC_DRIVER', driver: 'cloudinary', requires: ['CLOUDINARY_URL'] },
  {
    field: 'STORAGE_PRIVATE_DRIVER',
    driver: 's3',
    requires: ['S3_BUCKET_PRIVATE', 'S3_REGION', 'S3_ACCESS_KEY_ID', 'S3_SECRET_ACCESS_KEY'],
  },
  { field: 'MAILER_DRIVER', driver: 'resend', requires: ['RESEND_API_KEY'] },
  { field: 'CAPTCHA_DRIVER', driver: 'turnstile', requires: ['TURNSTILE_SECRET_KEY'] },
  { field: 'VIRUS_SCAN_DRIVER', driver: 'clamav', requires: ['CLAMAV_HOST'] },
  {
    field: 'REVALIDATE_DRIVER',
    driver: 'http',
    requires: ['FRONTEND_REVALIDATE_URL', 'FRONTEND_REVALIDATE_SECRET'],
  },
] as const;

const SECRETS_CHECKED_IN_PRODUCTION = [
  'JWT_ACCESS_SECRET',
  'ENCRYPTION_KEY',
  'IP_HASH_SALT',
] as const;

const refinedSchema = envSchema.superRefine((value, ctx) => {
  // A driver selected without its credentials fails here rather than on the
  // first request that happens to need it.
  for (const { field, driver, requires } of DRIVER_REQUIREMENTS) {
    if (value[field] !== driver) continue;
    for (const key of requires) {
      if (value[key] === undefined) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: [key],
          message: `${key} is required when ${field} is "${driver}"`,
        });
      }
    }
  }

  if (value.NODE_ENV !== 'production') return;

  // The local image driver writes files that only the dev static mount serves,
  // and stamps their URLs onto media records permanently. Booting production on
  // it would fill the database with URLs that 404 for ever, so it is refused at
  // startup rather than discovered on the first upload.
  if (value.STORAGE_PUBLIC_DRIVER === 'local') {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['STORAGE_PUBLIC_DRIVER'],
      message: 'STORAGE_PUBLIC_DRIVER must be "cloudinary" in production; "local" is dev only',
    });
  }

  // The local *private* driver matters more: it keeps CVs on the app
  // container's disk and mounts an unauthenticated redemption route to serve
  // them. Protecting the public driver and not this one would have been
  // exactly backwards.
  if (value.STORAGE_PRIVATE_DRIVER === 'local') {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['STORAGE_PRIVATE_DRIVER'],
      message: 'STORAGE_PRIVATE_DRIVER must be "s3" in production; "local" is dev only',
    });
  }

  // `noop` reports every file clean, and the dashboard then tells HR the CV
  // was scanned. Running ClamAV means a second always-on service, which is not
  // available on every hosting plan — so this is an opt-out rather than a
  // refusal, and it has to be taken deliberately. `server.ts` logs a warning on
  // every start while it is in force, so it cannot be forgotten quietly.
  if (value.VIRUS_SCAN_DRIVER === 'noop' && !value.ALLOW_UNSCANNED_UPLOADS) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['VIRUS_SCAN_DRIVER'],
      message:
        'VIRUS_SCAN_DRIVER is "noop", which marks every CV clean without looking at it. ' +
        'Set VIRUS_SCAN_DRIVER=clamav, or set ALLOW_UNSCANNED_UPLOADS=true to accept the risk.',
    });
  }

  // Mail would otherwise go nowhere, silently, for every acknowledgement and
  // every notification to the firm.
  if (value.MAILER_DRIVER === 'log') {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['MAILER_DRIVER'],
      message: 'MAILER_DRIVER must be "resend" in production; "log" sends nothing',
    });
  }

  for (const key of SECRETS_CHECKED_IN_PRODUCTION) {
    if (PLACEHOLDER_SECRETS.has(value[key].toLowerCase())) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: [key],
        message: `${key} still holds the .env.example placeholder; generate a real secret`,
      });
    }
  }
});

export type Config = Readonly<z.infer<typeof refinedSchema>>;

export class ConfigError extends Error {
  public readonly issues: readonly string[];

  constructor(issues: readonly string[]) {
    super(`Invalid environment configuration:\n${issues.map((i) => `  - ${i}`).join('\n')}`);
    this.name = 'ConfigError';
    this.issues = issues;
  }
}

/**
 * Parse an environment bag into a frozen config.
 *
 * Exported separately from `config` so tests can exercise success and failure
 * without mutating the real `process.env`.
 *
 * @throws {ConfigError} listing every problem at once, not just the first.
 */
/**
 * Accept Cloudinary's credentials in either form.
 *
 * The dashboard presents three separate values; `CLOUDINARY_URL` packs the
 * same three into one string. Being handed the dashboard's own variables and
 * having the API refuse to start is a poor first five minutes, so the three
 * are folded into the one the rest of the code reads.
 *
 * An explicit `CLOUDINARY_URL` always wins. The key and secret are percent
 * encoded, since they sit in the userinfo part of a URL.
 */
function withCloudinaryUrl(
  source: Record<string, string | undefined>
): Record<string, string | undefined> {
  const existing = source.CLOUDINARY_URL?.trim() ?? '';
  if (existing !== '') return source;

  const cloudName = source.CLOUDINARY_CLOUD_NAME?.trim() ?? '';
  const apiKey = source.CLOUDINARY_API_KEY?.trim() ?? '';
  const apiSecret = source.CLOUDINARY_API_SECRET?.trim() ?? '';

  if (cloudName === '' || apiKey === '' || apiSecret === '') return source;

  return {
    ...source,
    CLOUDINARY_URL: `cloudinary://${encodeURIComponent(apiKey)}:${encodeURIComponent(apiSecret)}@${cloudName}`,
  };
}

export function parseEnv(source: Record<string, string | undefined>): Config {
  const result = refinedSchema.safeParse(withCloudinaryUrl(source));

  if (!result.success) {
    const issues = result.error.issues.map((issue) => {
      const path = issue.path.join('.');
      return path === '' ? issue.message : `${path}: ${issue.message}`;
    });
    throw new ConfigError(issues);
  }

  return Object.freeze(result.data);
}

export const config: Config = parseEnv(process.env);

export const isProduction = config.NODE_ENV === 'production';
export const isTest = config.NODE_ENV === 'test';
