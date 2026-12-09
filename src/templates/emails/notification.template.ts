import { config } from '../../config/env.js';
import type { SentMail } from '../../interfaces/integrations/mailer.interface.js';

/**
 * The email copy of a bell notification (ADR-081).
 *
 * It carries exactly what the bell does — a title naming the reference or the
 * kind of item, an optional second line such as the office, and a link into
 * the dashboard — and nothing about the person who wrote in
 * (`.claude/rules/submissions.md`). The details stay behind the login.
 */

export interface NotificationMailContent {
  readonly title: string;
  readonly body: string | null;
  /** A dashboard path such as `/enquiries/{id}`. */
  readonly link: string | null;
}

const escapeHtml = (value: string): string =>
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export const dashboardUrl = (path: string | null): string =>
  `${config.ADMIN_DASHBOARD_URL.replace(/\/$/, '')}${path ?? '/'}`;

export function notificationMail(content: NotificationMailContent): Omit<SentMail, 'to'> {
  const link = dashboardUrl(content.link);
  const lines = [content.title, ...(content.body === null ? [] : [content.body])];

  const text = [
    ...lines,
    '',
    `Open the dashboard: ${link}`,
    '',
    'The details are deliberately not included in this email. You can choose which alerts ' +
      'you receive under My account in the dashboard.',
  ].join('\n');

  return {
    subject: content.title,
    text,
    html:
      lines.map((line) => `<p>${escapeHtml(line)}</p>`).join('') +
      `<p><a href="${escapeHtml(link)}">Open the dashboard</a></p>` +
      `<p>The details are deliberately not included in this email. You can choose which ` +
      `alerts you receive under My account in the dashboard.</p>`,
  };
}
