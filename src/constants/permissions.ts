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
    'write_insights',
    'approve_insights',
    'edit_own_profile',
    'edit_any_profile',
    'bookings_messages',
    'careers',
    'media_library',
    'users_roles_settings',
  ],
  labels: {
    edit_pages: 'Edit pages and shared blocks',
    publish_pages: 'Publish pages',
    write_insights: 'Write Insights',
    approve_insights: 'Approve Insights',
    edit_own_profile: 'Edit own People profile',
    edit_any_profile: 'Edit any People profile',
    bookings_messages: 'Bookings and Messages',
    careers: 'Careers roles',
    media_library: 'Media library',
    users_roles_settings: 'Users, roles and settings',
  },
} as const satisfies { values: readonly string[]; labels: Record<string, string> };

export type Permission = (typeof PERMISSIONS.values)[number];

export const BUILT_IN_ROLES = {
  values: ['super_admin', 'comms_editor', 'reviewer', 'author', 'intake', 'hr'],
  labels: {
    super_admin: 'Super admin',
    comms_editor: 'Communications editor',
    reviewer: 'Reviewer',
    author: 'Author',
    intake: 'Intake',
    hr: 'HR',
  },
} as const satisfies { values: readonly string[]; labels: Record<string, string> };

export type BuiltInRole = (typeof BUILT_IN_ROLES.values)[number];

/** Exactly the ticks in the design's table (U0-1), column by column. */
export const ROLE_PERMISSIONS: Readonly<Record<BuiltInRole, readonly Permission[]>> = {
  super_admin: PERMISSIONS.values,
  comms_editor: [
    'edit_pages',
    'publish_pages',
    'write_insights',
    'approve_insights',
    'edit_own_profile',
    'edit_any_profile',
    'careers',
    'media_library',
  ],
  reviewer: ['write_insights', 'approve_insights', 'edit_own_profile', 'media_library'],
  author: ['write_insights', 'edit_own_profile', 'media_library'],
  intake: ['edit_own_profile', 'bookings_messages'],
  hr: ['edit_own_profile', 'careers'],
};

/** The four ADR-043 roles and what each became (ADR-079's migration). */
export const LEGACY_ROLES: Readonly<Record<string, BuiltInRole>> = {
  admin: 'super_admin',
  editor: 'comms_editor',
  hr: 'hr',
  business_dev: 'intake',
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
 * holds: Intake's real work is the inbox, and preview shows every draft on the
 * site, not just their own profile.
 */
export const PREVIEW_PERMISSIONS: readonly Permission[] = [
  'edit_pages',
  'publish_pages',
  'write_insights',
  'approve_insights',
  'edit_any_profile',
  'careers',
];
