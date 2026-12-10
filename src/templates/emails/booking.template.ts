import { fillPlaceholders } from '../../helpers/placeholder.helper.js';
import type { SentMail } from '../../interfaces/integrations/mailer.interface.js';
import type { IBookingEmailTemplate, IBookingEmails } from '../../interfaces/booking.interface.js';

/**
 * Booking emails (ADR-113): editable plain text with `{placeholder}`s, and
 * the defaults the firm starts from.
 *
 * The client's emails may use their first name. The lawyer's email is a
 * notification to the firm (`.claude/rules/submissions.md`), so it is filled
 * from values that hold nothing the client typed: an unknown placeholder is
 * left as written rather than filled.
 */

const SIGN_OFF = 'S.P.A. Ajibade & Co.';

export const DEFAULT_BOOKING_EMAILS: IBookingEmails = {
  received: {
    subject: 'We have received your booking ({reference})',
    body: [
      'Dear {firstName},',
      '',
      'Thank you for booking a meeting with {lawyer} on {dateTime} (Lagos time). We will confirm it shortly.',
      '',
      'Your reference is {reference}. Please quote it in any correspondence.',
      '',
      SIGN_OFF,
    ].join('\n'),
  },
  confirmed: {
    subject: 'Your meeting with {lawyer} is confirmed',
    body: [
      'Dear {firstName},',
      '',
      'Your meeting with {lawyer} is confirmed for {dateTime} (Lagos time).',
      '',
      'Where: {where}',
      '',
      'We will remind you the day before.',
      '',
      SIGN_OFF,
    ].join('\n'),
  },
  lawyerNew: {
    subject: 'New booking {reference}',
    body: [
      '{lawyer},',
      '',
      'A client has booked a meeting with you on {dateTime} (Lagos time), reference {reference}.',
      '',
      'Open it in the dashboard: {link}',
      '',
      "The client's details are in the dashboard and deliberately not in this email.",
    ].join('\n'),
  },
  reminder: {
    subject: 'Reminder: your meeting with {lawyer} tomorrow',
    body: [
      'Dear {firstName},',
      '',
      'A reminder of your meeting tomorrow, {dateTime} (Lagos time), with {lawyer}.',
      '',
      'Where: {where}',
      '',
      'Need to change it? Reply to this email.',
      '',
      SIGN_OFF,
    ].join('\n'),
  },
};

export const DEFAULT_CONFIRMATION_MESSAGE = 'Thank you. Your request has been sent.';

export interface Attachment {
  readonly filename: string;
  readonly content: string;
  readonly contentType: string;
}

const escapeHtml = (value: string): string =>
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Plain text, plus the same text as paragraphs for mail clients that prefer HTML. */
function asMail(subject: string, text: string): Omit<SentMail, 'to'> {
  const html = text
    .split(/\n{2,}/)
    .map((paragraph) => `<p>${escapeHtml(paragraph).replace(/\n/g, '<br />')}</p>`)
    .join('');
  return { subject, text, html };
}

export const renderBookingEmail = (
  template: IBookingEmailTemplate,
  values: Record<string, string>
): Omit<SentMail, 'to'> =>
  asMail(
    fillPlaceholders(template.subject, values).replace(/[\r\n]+/g, ' '),
    fillPlaceholders(template.body, values)
  );

/**
 * A one-off message the firm writes when it moves, cancels, declines or
 * engages a booking. Its text is the firm's own; the subject is fixed.
 */
export function bookingMessageEmail(
  subject: string,
  firstName: string,
  message: string,
  footer: readonly string[] = []
): Omit<SentMail, 'to'> {
  return asMail(
    subject,
    [`Dear ${firstName},`, '', message, ...footer.flatMap((line) => ['', line]), '', SIGN_OFF].join(
      '\n'
    )
  );
}

/** A short internal email to a lawyer: the reference and a link, nothing the client typed. */
export const lawyerNoticeEmail = (
  subject: string,
  line: string,
  link: string
): Omit<SentMail, 'to'> =>
  asMail(subject, [line, '', `Open it in the dashboard: ${link}`].join('\n'));
