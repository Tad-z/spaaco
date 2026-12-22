/**
 * Permissions and the built-in roles (ADR-079).
 *
 * The rows of the design's "Roles and permissions" table, one id each. Access
 * to every admin route is stated as permissions, never as role names, so a
 * custom role works anywhere its permissions do.
 */

export const PERMISSIONS = {
  values: [
    'edit_pages',
    'publish_pages',
    'edit_own_profile',
    'edit_any_profile',
    'bookings_messages',
    'careers',
    'media_library',
    'users_roles_settings',
  ],
  labels: {
    edit_pages: 'Edit pages, insights and shared content',
    publish_pages: 'Publish pages and insights',
    edit_own_profile: 'Edit own People profile',
    edit_any_profile: 'Edit any People profile',
    bookings_messages: 'Messages, enquiries and subscribers',
    careers: 'Careers roles and the Careers page',
    media_library: 'Media library',
    users_roles_settings: 'Users, roles and site settings',
  },
} as const satisfies { values: readonly string[]; labels: Record<string, string> };

export type Permission = (typeof PERMISSIONS.values)[number];

/** The four roles of the designer's round 4 answers (ADR-147). */
export const BUILT_IN_ROLES = {
  values: ['super_admin', 'business_dev', 'hr', 'coo'],
  labels: {
    super_admin: 'IT manager',
    business_dev: 'Business development',
    hr: 'HR',
    coo: 'COO',
  },
} as const satisfies { values: readonly string[]; labels: Record<string, string> };

export type BuiltInRole = (typeof BUILT_IN_ROLES.values)[number];

/** Business development edits and publishes all content, plus the inbox (ADR-147). */
const BUSINESS_DEV: readonly Permission[] = [
  'edit_pages',
  'publish_pages',
  'edit_own_profile',
  'edit_any_profile',
  'bookings_messages',
  'careers',
  'media_library',
];

export const ROLE_PERMISSIONS: Readonly<Record<BuiltInRole, readonly Permission[]>> = {
  super_admin: PERMISSIONS.values,
  business_dev: BUSINESS_DEV,
  hr: ['edit_own_profile', 'careers'],
  // Starts like Business development; the IT manager narrows it per person (ADR-148).
  coo: BUSINESS_DEV,
};

/**
 * Every role key an account may still hold from before, and what it is now:
 * ADR-043's four, then ADR-079's six (ADR-147). The current keys map to
 * themselves, so the migration is idempotent.
 */
export const LEGACY_ROLES: Readonly<Record<string, BuiltInRole>> = {
  admin: 'super_admin',
  editor: 'business_dev',
  comms_editor: 'business_dev',
  reviewer: 'business_dev',
  author: 'business_dev',
  intake: 'business_dev',
  hr: 'hr',
  business_dev: 'business_dev',
};

/** A role key: a built-in name or a custom role's generated key. */
export const ROLE_KEY_PATTERN = /^[a-z][a-z0-9_]{1,39}$/;

export const isBuiltInRole = (key: string): key is BuiltInRole =>
  (BUILT_IN_ROLES.values as readonly string[]).includes(key);

export const isPermission = (value: string): value is Permission =>
  (PERMISSIONS.values as readonly string[]).includes(value);

/**
 * Permissions that make a user a content worker, which is what lets them see
 * drafts through `?preview=true`. Not `edit_own_profile`, which every role
 * holds, and not the inbox: preview shows every draft on the site, not just
 * their own profile.
 */
export const PREVIEW_PERMISSIONS: readonly Permission[] = [
  'edit_pages',
  'publish_pages',
  'edit_any_profile',
  'careers',
];
