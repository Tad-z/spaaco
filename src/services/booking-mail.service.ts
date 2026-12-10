import { sendMail } from './notify.service.js';
import { firstNameOf } from './submission.service.js';
import { getBookingSettings } from './booking-setup.service.js';
import { formatLagos } from '../helpers/booking-slots.helper.js';
import { buildIcs } from '../helpers/ics.helper.js';
import {
  bookingMessageEmail,
  lawyerNoticeEmail,
  renderBookingEmail,
} from '../templates/emails/booking.template.js';
import { dashboardUrl } from '../templates/emails/notification.template.js';
import type { SentMail } from '../interfaces/integrations/mailer.interface.js';
import type {
  IBookingDoc,
  IBookingEmails,
  IBookingLawyerDoc,
} from '../interfaces/booking.interface.js';

/**
 * Booking emails (ADR-113). Best effort, like every email here: the booking is
 * saved before any is sent, and `sendMail` swallows and logs a failure.
 *
 * The client's emails come from the editable templates; the lawyer's carry
 * the reference, the time and a dashboard link, never what the client typed
 * (`.claude/rules/submissions.md`).
 */

/** As on the profile: "Dr." is the only honorific shown, post-nominals appended. */
export function lawyerDisplayName(lawyer: IBookingLawyerDoc | null | undefined): string {
  const person = lawyer?.person;
  if (!person) return 'the firm';
  const prefix = person.honorific === 'Dr.' ? 'Dr. ' : '';
  const suffix = person.postNominals ? `, ${person.postNominals}` : '';
  return `${prefix}${person.firstName} ${person.lastName}${suffix}`;
}

const bookingLink = (booking: IBookingDoc): string =>
  dashboardUrl(`/bookings/${booking._id.toHexString()}`);

function where(booking: IBookingDoc): string {
  const office = booking.office;
  if (booking.mode === 'in_person') {
    return office
      ? `In person at the ${office.name} office, ${office.address ?? ''}`.trim()
      : 'In person';
  }
  // Teams links wait for the Microsoft 365 connection (ADR-113).
  return 'Microsoft Teams (we will send you the link)';
}

/** Values every template may use; the lawyer's set leaves out the client's name. */
function valuesFor(booking: IBookingDoc, forLawyer: boolean): Record<string, string> {
  const shared = {
    lawyer: lawyerDisplayName(booking.lawyer),
    dateTime: formatLagos(booking.startsAt),
    where: where(booking),
    meetingLink: 'to follow',
    officeAddress: booking.office?.address ?? '',
    reference: booking.reference,
  };
  return forLawyer
    ? { ...shared, link: bookingLink(booking) }
    : { ...shared, firstName: firstNameOf(booking.fullName) };
}

function invite(booking: IBookingDoc): NonNullable<SentMail['attachments']>[number] {
  return {
    filename: 'meeting.ics',
    contentType: 'text/calendar; method=REQUEST',
    content: buildIcs({
      uid: `${booking.reference}@spaajibade.com`,
      // Grows with every send, so a moved meeting replaces the old one.
      sequence: Math.floor(Date.now() / 1000),
      start: booking.startsAt,
      end: booking.endsAt,
      summary: `Meeting with ${lawyerDisplayName(booking.lawyer)}, S.P.A. Ajibade & Co.`,
      description: `Reference ${booking.reference}`,
      location: where(booking),
    }),
  };
}

type ClientTemplate = Exclude<keyof IBookingEmails, 'lawyerNew'>;

/** One of the client's templated emails: received, confirmed or the reminder. */
export async function sendClientTemplate(
  booking: IBookingDoc,
  which: ClientTemplate
): Promise<void> {
  const settings = await getBookingSettings();
  const withInvite = which === 'confirmed' && settings.attachIcs;
  await sendMail({
    to: booking.email,
    ...renderBookingEmail(settings.emails[which], valuesFor(booking, false)),
    ...(settings.replyTo ? { replyTo: settings.replyTo } : {}),
    ...(withInvite ? { attachments: [invite(booking)] } : {}),
  });
}

/** The firm's own message to the client, with the meeting attached when it moved. */
export async function sendClientMessage(
  booking: IBookingDoc,
  subject: string,
  message: string,
  options: { withMeeting?: boolean } = {}
): Promise<void> {
  const settings = await getBookingSettings();
  const footer = options.withMeeting
    ? [
        `When: ${formatLagos(booking.startsAt)} (Lagos time), with ${lawyerDisplayName(booking.lawyer)}`,
        `Where: ${where(booking)}`,
      ]
    : [];
  await sendMail({
    to: booking.email,
    ...bookingMessageEmail(subject, firstNameOf(booking.fullName), message, footer),
    ...(settings.replyTo ? { replyTo: settings.replyTo } : {}),
    ...(options.withMeeting === true && settings.attachIcs
      ? { attachments: [invite(booking)] }
      : {}),
  });
}

/** "Lawyer: new booking" to whoever the booking is with now. */
export async function sendLawyerNew(booking: IBookingDoc): Promise<void> {
  const email = booking.lawyer?.person?.email;
  if (!email) return;
  const settings = await getBookingSettings();
  await sendMail({
    to: email,
    ...renderBookingEmail(settings.emails.lawyerNew, valuesFor(booking, true)),
  });
}

/** A one-line internal note to a lawyer about a booking. */
export async function sendLawyerNotice(
  lawyer: IBookingLawyerDoc | null,
  booking: IBookingDoc,
  subject: string,
  line: string
): Promise<void> {
  const email = lawyer?.person?.email;
  if (!email) return;
  await sendMail({ to: email, ...lawyerNoticeEmail(subject, line, bookingLink(booking)) });
}
