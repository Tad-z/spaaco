import type { SentMail } from '../../interfaces/integrations/mailer.interface.js';

/**
 * The acknowledgement a submission sends its submitter. The firm's copy is a
 * notification now (`notification.template.ts`, ADR-081), and carries the
 * reference, the form type and a link, and nothing else
 * (`.claude/rules/submissions.md`).
 *
 * The acknowledgement goes to the person who wrote it, so their own first name
 * is theirs to receive — but it still quotes the reference rather than
 * restating what they sent.
 */

export type SubmissionKind = 'enquiry' | 'message' | 'application';

const LABELS: Record<SubmissionKind, string> = {
  enquiry: 'mandate enquiry',
  message: 'message',
  application: 'job application',
};

const escapeHtml = (value: string): string =>
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** The submitter's copy: confirmation, their reference, and no restatement. */
export function acknowledgementEmail(
  kind: SubmissionKind,
  reference: string,
  firstName: string,
  firmName: string
): Omit<SentMail, 'to'> {
  const label = LABELS[kind];

  const text = [
    `Dear ${firstName},`,
    '',
    `Thank you for your ${label}. We have received it and a member of the firm will be in touch.`,
    '',
    `Your reference is ${reference}. Please quote it in any correspondence.`,
    '',
    'Kind regards,',
    firmName,
  ].join('\n');

  return {
    subject: `We have received your ${label} (${reference})`,
    text,
    html:
      `<p>Dear ${escapeHtml(firstName)},</p>` +
      `<p>Thank you for your ${escapeHtml(label)}. We have received it and a member of the firm ` +
      `will be in touch.</p>` +
      `<p>Your reference is <strong>${escapeHtml(reference)}</strong>. Please quote it in any ` +
      `correspondence.</p>` +
      `<p>Kind regards,<br />${escapeHtml(firmName)}</p>`,
  };
}
