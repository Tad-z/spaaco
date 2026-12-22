import { config } from '../../config/env.js';
import type { SentMail } from '../../interfaces/integrations/mailer.interface.js';

/**
 * Account emails: a password reset (ADR-080; invitations went with ADR-161).
 *
 * Each carries one link with a single-use token in its query string, and
 * nothing else that would help someone who intercepted it. The token is never
 * logged; the log mailer records only the subject and the recipient's domain.
 */

const escapeHtml = (value: string): string =>
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const dashboard = (): string => config.ADMIN_DASHBOARD_URL.replace(/\/$/, '');

export const resetLink = (token: string): string =>
  `${dashboard()}/reset-password?token=${encodeURIComponent(token)}`;

function build(
  subject: string,
  lines: readonly string[],
  link: string,
  cta: string
): Omit<SentMail, 'to'> {
  return {
    subject,
    text: [...lines, '', `${cta}: ${link}`].join('\n'),
    html:
      lines.map((line) => (line === '' ? '' : `<p>${escapeHtml(line)}</p>`)).join('') +
      `<p><a href="${escapeHtml(link)}">${escapeHtml(cta)}</a></p>`,
  };
}

export function resetEmail(name: string, token: string, minutes: number): Omit<SentMail, 'to'> {
  return build(
    'Reset your SPA Ajibade admin password',
    [
      `Dear ${name},`,
      '',
      `Use the link below to choose a new password. It works once, for ${String(minutes)} minutes.`,
      'Every other device will be signed out when you save it.',
      'If you did not ask for this, you can ignore this email.',
    ],
    resetLink(token),
    'Choose a new password'
  );
}
