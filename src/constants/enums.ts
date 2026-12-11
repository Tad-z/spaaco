import type {
  BookingEarliest,
  BookingStatus,
  BrokenLinkReason,
  ButtonStyle,
  EmploymentType,
  FaqPlace,
  InsightCategory,
  InsightFormat,
  InsightType,
  LegacySource,
  LinkKind,
  MediaKind,
  MeetingMode,
  NotificationType,
  PageKey,
  PersonRole,
  PersonRoleFilter,
  RedirectSource,
  TimeOffType,
  Weekday,
  WorkMode,
} from '../types/api.js';

/**
 * Every enum the API exposes, with the label the UI shows.
 *
 * The value types come from the OpenAPI spec, so adding a value here that the
 * contract does not define — or forgetting a label — fails `npm run typecheck`
 * rather than reaching the frontend as an unrenderable value. Models and
 * validators read `values` from here; serializers read `labels`. Never inline
 * an enum array anywhere else.
 */

export const CONTENT_STATUSES = {
  values: ['draft', 'published'],
  labels: { draft: 'Draft', published: 'Published' },
} as const satisfies { values: readonly string[]; labels: Record<string, string> };

export type ContentStatus = (typeof CONTENT_STATUSES.values)[number];

export const PERSON_ROLES = {
  values: [
    'managing_partner',
    'partner',
    'executive',
    'associate_partner',
    'senior_associate',
    'associate',
    'trainee_associate',
    'consultant',
  ] as const satisfies readonly PersonRole[],
  labels: {
    managing_partner: 'Managing Partner',
    partner: 'Partner',
    // Management who are not lawyers; their jobTitle is normally shown instead (ADR-068).
    executive: 'Executive',
    associate_partner: 'Associate Partner',
    senior_associate: 'Senior Associate',
    associate: 'Associate',
    trainee_associate: 'Trainee Associate',
    consultant: 'Consultant',
  } satisfies Record<PersonRole, string>,
} as const;

/** The directory's four groups, the tabs the firm renames and orders (ADR-087). */
export const DIRECTORY_GROUPS = [
  'management',
  'partner',
  'associate',
  'consultant',
] as const satisfies readonly PersonRoleFilter[];

/** What happens to a leaver's posts (ADR-087). */
export const LEAVER_POSTS = ['keep_name', 'reassign', 'firm'] as const;

/** How a role takes applications: a CV by email or a link to a form (ADR-088). */
export const JOB_APPLY_BY = ['email', 'form'] as const;

/** What `?role=` accepts on the directory: the Management tab plus every role (ADR-068). */
export const PERSON_ROLE_FILTERS = [
  'management',
  ...PERSON_ROLES.values,
] as const satisfies readonly PersonRoleFilter[];

/**
 * The categories every site starts with (ADR-092). Categories are an editable
 * list now (`insightcategories`); these seed it, and stand in for it until the
 * migration has run, so their labels are only a fallback.
 */
export const INSIGHT_CATEGORIES = {
  values: [
    'firm_news',
    'articles',
    'insights',
    'regulatory_updates',
    'events',
    'pro_bono',
  ] as const satisfies readonly InsightCategory[],
  labels: {
    firm_news: 'Firm News',
    articles: 'Articles',
    insights: 'Insights',
    regulatory_updates: 'Regulatory Updates',
    events: 'Events',
    pro_bono: 'Pro Bono & Community Commitment',
  } satisfies Record<InsightCategory, string>,
} as const;

/**
 * Categories left out of every insight listing unless asked for by name.
 *
 * Pro bono stories are the Responsible Business page's grid, and the designs
 * show them nowhere else — not in "All insights & news", not in Home's Recent
 * Publications, not on a practice area or an attorney (ADR-049). One constant,
 * so the rule cannot be applied in four places and forgotten in a fifth.
 */
export const EXCLUDED_FROM_MAIN_LISTING: readonly InsightCategory[] = ['pro_bono'];

/** The listing tabs and the Insights & News nav dropdown before categories are migrated. */
export const PUBLIC_INSIGHT_CATEGORIES: readonly InsightCategory[] =
  INSIGHT_CATEGORIES.values.filter((category) => !EXCLUDED_FROM_MAIN_LISTING.includes(category));

/** A category key: lowercase words joined by underscores (ADR-092). */
export const CATEGORY_KEY_PATTERN = /^[a-z][a-z0-9_]{1,39}$/;

/** A built-in category's label, or the key itself, when no stored name is at hand. */
export const defaultCategoryLabel = (key: string): string =>
  (INSIGHT_CATEGORIES.labels as Record<string, string>)[key] ?? key;

/** Systems content may be imported from, recorded on each imported record (ADR-059). */
export const LEGACY_SOURCES = {
  values: ['wordpress'] as const satisfies readonly LegacySource[],
  labels: { wordpress: 'WordPress' } satisfies Record<LegacySource, string>,
} as const;

export const INSIGHT_FORMATS = {
  values: ['article', 'video'] as const satisfies readonly InsightFormat[],
  labels: { article: 'Article', video: 'Video' } satisfies Record<InsightFormat, string>,
} as const;

/** Post types (ADR-091): the type decides which fields a post has. */
export const INSIGHT_TYPES = {
  values: [
    'article',
    'announcement',
    'regulatory_update',
    'event',
    'gallery',
    'newsletter',
    'external_publication',
    'video',
    'essay',
  ] as const satisfies readonly InsightType[],
  labels: {
    article: 'Article',
    announcement: 'Announcement',
    regulatory_update: 'Regulatory update',
    event: 'Event',
    gallery: 'Photo gallery',
    newsletter: 'Newsletter issue',
    external_publication: 'External publication',
    video: 'Video',
    essay: 'Essay entry',
  } satisfies Record<InsightType, string>,
} as const;

/** A post's `format` follows its type: a video is watched, everything else read (ADR-091). */
export const formatForType = (type: InsightType): InsightFormat =>
  type === 'video' ? 'video' : 'article';

export const EMPLOYMENT_TYPES = {
  values: [
    'full_time',
    'part_time',
    'contract',
    'internship',
    'nysc',
    'one_year',
  ] as const satisfies readonly EmploymentType[],
  labels: {
    full_time: 'Full-time',
    part_time: 'Part-time',
    contract: 'Contract',
    internship: 'Internship',
    nysc: 'NYSC',
    // C1's Trainee (NYSC) role (ADR-134).
    one_year: 'One year',
  } satisfies Record<EmploymentType, string>,
} as const;

export const WORK_MODES = {
  values: ['onsite', 'hybrid', 'remote'] as const satisfies readonly WorkMode[],
  labels: { onsite: 'Onsite', hybrid: 'Hybrid', remote: 'Remote' } satisfies Record<
    WorkMode,
    string
  >,
} as const;

export const LINK_KINDS = {
  values: ['internal', 'external', 'action'] as const satisfies readonly LinkKind[],
  labels: { internal: 'Internal', external: 'External', action: 'Action' } satisfies Record<
    LinkKind,
    string
  >,
} as const;

/**
 * Where a stat's value comes from. Derived figures are recomputed on every read
 * so they cannot go stale (ADR-009).
 */
export const STAT_SOURCES = {
  values: [
    'manual',
    'computed:yearsSinceFounding',
    'computed:officeCount',
    'computed:practiceAreaCount',
  ],
  labels: {
    manual: 'Manual',
    'computed:yearsSinceFounding': 'Years since founding',
    'computed:officeCount': 'Number of offices',
    'computed:practiceAreaCount': 'Number of practice areas',
  },
} as const satisfies { values: readonly string[]; labels: Record<string, string> };

export type StatSource = (typeof STAT_SOURCES.values)[number];

export const PAGE_KEYS = {
  values: [
    'home',
    'about',
    'practice-areas',
    'people',
    'insights',
    'careers',
    'faq',
    'offices',
    'recognition',
    'responsible-business',
  ] as const satisfies readonly PageKey[],
  labels: {
    home: 'Home',
    about: 'About Us',
    'practice-areas': 'Practice Areas',
    people: 'Our People',
    insights: 'Insights & News',
    careers: 'Careers',
    faq: "FAQ's",
    offices: 'Our Offices',
    recognition: 'Recognition',
    'responsible-business': 'Responsible Business',
  } satisfies Record<PageKey, string>,
} as const;

/** Media library kinds: pictures, PDF documents (ADR-053) and MP4 videos (ADR-072). */
export const MEDIA_KINDS = {
  values: ['image', 'document', 'video'] as const satisfies readonly MediaKind[],
  labels: { image: 'Image', document: 'Document', video: 'Video' } satisfies Record<
    MediaKind,
    string
  >,
} as const;

/** Why the nightly report calls a link broken (ADR-097). */
export const BROKEN_LINK_REASONS = {
  values: [
    'old_wordpress',
    'not_found',
    'unreachable',
  ] as const satisfies readonly BrokenLinkReason[],
  labels: {
    old_wordpress: 'Old WordPress address',
    not_found: 'Page not found',
    unreachable: 'Site not reachable',
  } satisfies Record<BrokenLinkReason, string>,
} as const;

export const SUBMISSION_STATUSES = {
  values: ['new', 'in_review', 'closed'],
  labels: { new: 'New', in_review: 'In review', closed: 'Closed' },
} as const satisfies { values: readonly string[]; labels: Record<string, string> };

/** A message to the firm, as M1's tabs show it (ADR-141). */
export const MESSAGE_STATUSES = {
  values: ['new', 'replied', 'forwarded', 'handled'],
  labels: { new: 'New', replied: 'Replied', forwarded: 'Forwarded', handled: 'Handled' },
} as const satisfies { values: readonly string[]; labels: Record<string, string> };

/** A subscriber is kept when they leave, so N1's Unsubscribed tab can list them (ADR-142). */
export const SUBSCRIBER_STATUSES = ['subscribed', 'unsubscribed'] as const;

/** What the privacy requests log records (ADR-142, ADR-143). */
export const PRIVACY_REQUEST_KINDS = ['subscriber_removal', 'export', 'erasure'] as const;

export const APPLICATION_STATUSES = {
  values: ['new', 'shortlisted', 'rejected', 'hired'],
  labels: { new: 'New', shortlisted: 'Shortlisted', rejected: 'Rejected', hired: 'Hired' },
} as const satisfies { values: readonly string[]; labels: Record<string, string> };

export const SCAN_STATUSES = {
  values: ['pending', 'clean', 'infected'],
  labels: { pending: 'Pending', clean: 'Clean', infected: 'Infected' },
} as const satisfies { values: readonly string[]; labels: Record<string, string> };

/** What a notification is about (ADR-081). */
export const NOTIFICATION_TYPES = {
  values: [
    'new_booking',
    'new_message',
    'new_application',
    'review_requested',
    'comment_mention',
    'ai_unanswered',
    'upload_failed',
    'legal_approval',
  ] as const satisfies readonly NotificationType[],
  labels: {
    new_booking: 'New bookings',
    new_message: 'New messages',
    new_application: 'New job applications',
    review_requested: 'Posts waiting for review',
    comment_mention: 'Mentions in comments',
    ai_unanswered: 'Unanswered AI questions',
    upload_failed: 'Failed uploads',
    legal_approval: 'Legal pages waiting for approval',
  } satisfies Record<NotificationType, string>,
} as const;

/**
 * The kinds of alert a user can turn off for themselves: My account's four
 * "Notify me about" ticks (U4-1, ADR-131). Every other kind always reaches its
 * routed recipients.
 */
export const NOTIFICATION_PREFERENCES = [
  'new_booking',
  'review_requested',
  'comment_mention',
  'upload_failed',
] as const satisfies readonly NotificationType[];

export type NotificationPreference = (typeof NOTIFICATION_PREFERENCES)[number];

/** How a redirect came to exist (ADR-083). */
export const REDIRECT_SOURCES = {
  values: ['manual', 'auto'] as const satisfies readonly RedirectSource[],
  labels: { manual: 'Added by hand', auto: 'Created on rename' } satisfies Record<
    RedirectSource,
    string
  >,
} as const;

/** How a Home hero button is drawn (ADR-084). */
export const BUTTON_STYLES = {
  values: ['solid', 'outline'] as const satisfies readonly ButtonStyle[],
  labels: { solid: 'Solid', outline: 'Outline' } satisfies Record<ButtonStyle, string>,
} as const;

/**
 * Where Home's Recent Publications come from (ADR-084): the latest posts, or
 * the ones the editor pinned. Admin-only, so it is not a contract enum.
 */
export const PUBLICATION_MODES = {
  values: ['latest', 'pick'],
  labels: { latest: 'Latest', pick: 'Pick them' },
} as const satisfies { values: readonly string[]; labels: Record<string, string> };

export type PublicationMode = (typeof PUBLICATION_MODES.values)[number];

/** The Discuss a Mandate form fields whose labels the editor sets (ADR-101). */
export const MANDATE_FIELDS = [
  'fullName',
  'email',
  'phone',
  'organization',
  'practiceArea',
  'preferredOffice',
  'summary',
] as const;

/** How Our Offices lays out the office list (ADR-101). */
export const OFFICE_LAYOUTS = ['cards', 'list'] as const;

/** The announcement bar's colours (ADR-102). */
export const ANNOUNCEMENT_COLOURS = ['black', 'slate'] as const;

/** A menu item's automatic dropdown (ADR-102). */
export const NAV_DROPDOWNS = ['about', 'insightCategories'] as const;

/** Where a shared FAQ shows (ADR-102). */
export const FAQ_PLACES = [
  'home',
  'about',
  'practice-areas',
  'people',
  'insights',
  'careers',
  'offices',
  'faq',
  'discuss-a-mandate',
  'privacy',
] as const satisfies readonly FaqPlace[];

/** What a custom page starts from (ADR-103). */
export const CUSTOM_PAGE_TEMPLATES = ['blank', 'landing', 'legal'] as const;

/** Where a custom page shows in the menus (ADR-103). */
export const MENU_PLACEMENTS = ['none', 'dropdown', 'topBar'] as const;

/** The section library (ADR-103). */
export const LIBRARY_SECTION_TYPES = [
  'hero',
  'text',
  'imageText',
  'eventDetails',
  'agenda',
  'speakers',
  'gallery',
  'video',
  'faqs',
  'cta',
  'logos',
  'form',
] as const;

/** What a form section stands in for (ADR-103). */
export const FORM_SECTION_KINDS = ['signup', 'rsvp'] as const;

/** The booking pipeline (ADR-112). */
export const BOOKING_STATUSES = {
  values: [
    'new',
    'confirmed',
    'on_hold',
    'met',
    'engaged',
    'declined',
    'cancelled',
  ] as const satisfies readonly BookingStatus[],
  labels: {
    new: 'New',
    confirmed: 'Confirmed',
    on_hold: 'On hold',
    met: 'Met',
    engaged: 'Engaged',
    declined: 'Declined',
    cancelled: 'Cancelled',
  } satisfies Record<BookingStatus, string>,
} as const;

/** How a lawyer meets clients (ADR-111). */
export const MEETING_MODES = {
  values: ['teams', 'in_person'] as const satisfies readonly MeetingMode[],
  labels: { teams: 'Microsoft Teams', in_person: 'In person' } satisfies Record<
    MeetingMode,
    string
  >,
} as const;

export const WEEKDAYS = {
  values: ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'] as const satisfies readonly Weekday[],
  labels: {
    mon: 'Monday',
    tue: 'Tuesday',
    wed: 'Wednesday',
    thu: 'Thursday',
    fri: 'Friday',
    sat: 'Saturday',
    sun: 'Sunday',
  } satisfies Record<Weekday, string>,
} as const;

export const TIME_OFF_TYPES = {
  values: ['leave', 'court', 'other'] as const satisfies readonly TimeOffType[],
  labels: { leave: 'Leave', court: 'Court', other: 'Other' } satisfies Record<TimeOffType, string>,
} as const;

/** The "Earliest booking" meeting rule (ADR-111). */
export const BOOKING_EARLIEST = {
  values: [
    'same_day',
    'next_day',
    'next_working_day',
  ] as const satisfies readonly BookingEarliest[],
  labels: {
    same_day: 'Later the same day',
    next_day: 'Next day',
    next_working_day: 'Next working day',
  } satisfies Record<BookingEarliest, string>,
} as const;
