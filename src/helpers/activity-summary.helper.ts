/**
 * The readable line for an activity log entry (ADR-149), from its action:
 * `insights.publish` with key `tax-update` reads `Published insights "tax-update"`.
 */

const WHOLE: Readonly<Record<string, string>> = {
  'user.create': 'Added a user',
  'user.temporary_password': 'Gave a user a one-time password',
  'user.update': 'Edited a user',
  'user.role.change': "Changed a user's role",
  'user.permissions.change': "Changed a user's permissions",
  'user.deactivate': 'Deactivated a user',
  'user.reactivate': 'Reactivated a user',
  'user.password_reset.send': 'Sent a password reset',
  'auth.login': 'Signed in',
  'auth.lockout': 'Account locked after failed sign-ins',
  'auth.password.change': 'Changed their password',
  'auth.password_reset': 'Reset their password',
  'settings.notifications.update': 'Changed notification routing',
};

const VERBS: Readonly<Record<string, string>> = {
  save: 'Saved changes to',
  publish: 'Published',
  unpublish: 'Unpublished',
  schedule: 'Scheduled',
  unschedule: 'Cancelled the schedule of',
  discard: 'Discarded changes to',
  create: 'Created',
  update: 'Updated',
  delete: 'Deleted',
  restore: 'Restored',
  reorder: 'Reordered',
};

const SUBJECTS: Readonly<Record<string, string>> = {
  settings: 'site settings',
  page: 'page',
  legalPage: 'legal page',
  role: 'role',
};

const humanise = (text: string): string => text.replace(/[._-]+/g, ' ').trim();

export function activitySummary(action: string, key: string | null): string {
  const whole = WHOLE[action];
  if (whole !== undefined) return whole;

  const dot = action.lastIndexOf('.');
  const verb = dot === -1 ? undefined : VERBS[action.slice(dot + 1)];
  if (verb === undefined) {
    const text = humanise(action);
    return text.charAt(0).toUpperCase() + text.slice(1);
  }

  const thing = action.slice(0, dot);
  const subject = SUBJECTS[thing] ?? humanise(thing);
  return key === null ? `${verb} ${subject}` : `${verb} ${subject} "${key}"`;
}
