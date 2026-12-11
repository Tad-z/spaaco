import type { SentMail } from '../../interfaces/integrations/mailer.interface.js';

/**
 * The emails M1–M2 send (ADR-141).
 *
 * The reply is the firm's own words to the sender. The office's copy of a
 * forward carries the reference, the note and a dashboard link, never what the
 * sender wrote (`.claude/rules/submissions.md`); the sender's notice uses only
 * their first name.
 */

const escapeHtml = (value: string): string =>
  value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const paragraphs = (text: string): string =>
  text
    .split(/\n{2,}/)
    .map((block) => `<p>${escapeHtml(block).replace(/\n/g, '<br />')}</p>`)
    .join('');

export function messageReplyEmail(
  subject: string | null,
  reference: string,
  text: string
): Omit<SentMail, 'to'> {
  return {
    subject: `Re: ${subject ?? 'Your message'} (${reference})`,
    text,
    html: paragraphs(text),
  };
}

export function messageForwardedToOfficeEmail(
  reference: string,
  officeName: string,
  note: string | null,
  link: string
): Omit<SentMail, 'to'> {
  const lines = [
    `Message ${reference} has been forwarded to the ${officeName} office.`,
    ...(note === null ? [] : ['', `Note: ${note}`]),
    '',
    `Open it in the dashboard: ${link}`,
  ];

  return {
    subject: `Message ${reference} forwarded to ${officeName}`,
    text: lines.join('\n'),
    html:
      `<p>Message ${escapeHtml(reference)} has been forwarded to the ${escapeHtml(officeName)} ` +
      `office.</p>` +
      (note === null ? '' : `<p>Note: ${escapeHtml(note)}</p>`) +
      `<p><a href="${escapeHtml(link)}">Open it in the dashboard</a></p>`,
  };
}

export function messageForwardedToSenderEmail(
  firstName: string,
  reference: string,
  officeName: string,
  firmName: string
): Omit<SentMail, 'to'> {
  const body = `Your message (${reference}) has gone to our ${officeName} office, who will be in touch.`;

  return {
    subject: `Your message has gone to our ${officeName} office (${reference})`,
    text: [`Dear ${firstName},`, '', body, '', 'Kind regards,', firmName].join('\n'),
    html:
      `<p>Dear ${escapeHtml(firstName)},</p><p>${escapeHtml(body)}</p>` +
      `<p>Kind regards,<br />${escapeHtml(firmName)}</p>`,
  };
}
