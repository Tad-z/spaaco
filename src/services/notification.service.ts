import type { Types } from 'mongoose';
import { logger } from '../core/logger.js';
import { Notification, Office, Settings, User } from '../models/index.js';
import { sendMail } from './notify.service.js';
import { notificationMail } from '../templates/emails/notification.template.js';
import type { NotificationType, UserRole } from '../types/api.js';
import type {
  INotificationRoute,
  ISettingsNotifications,
} from '../interfaces/notification.interface.js';

/**
 * `notify(event, payload)`: the one way anything tells admin users something
 * (ADR-081).
 *
 * Who hears comes from the live settings (`notifications`, by office for
 * bookings) or from the event itself (a chosen reviewer, the uploader). Each
 * user's own choices then narrow the channels, and extra inboxes in settings
 * get email only. SMS is a stored setting with no sender yet. A user can turn
 * off only the four kinds My account lists (ADR-131); every other kind always
 * reaches them.
 *
 * Best effort, like all mail here: the thing being announced has already
 * happened, so a failure is logged by event type and swallowed. Nothing a
 * submitter wrote is ever put in a title, a body or a log line.
 */

export interface NotifyPayloads {
  /** A mandate enquiry, or a booking with a time (ADR-112). */
  new_booking: {
    reference: string;
    enquiryId?: Types.ObjectId;
    bookingId?: Types.ObjectId;
    officeId: Types.ObjectId | null;
  };
  new_message: { reference: string; messageId: Types.ObjectId };
  new_application: { reference: string; applicationId: Types.ObjectId };
  /** Raised by the review workflow (A3). */
  review_requested: { insightId: Types.ObjectId; title: string; reviewerIds: Types.ObjectId[] };
  /** Raised by inline comments (A3). */
  comment_mention: { userIds: Types.ObjectId[]; where: string; link: string };
  /** Raised by the AI assistant, when it exists. */
  ai_unanswered: { count: number };
  /** Raised by bulk upload (A4) for the user who uploaded. */
  upload_failed: { userId: Types.ObjectId; fileCount: number };
  /**
   * A legal page change sent to its approver, or sent back to whoever asked
   * (ADR-090). `note` is the sender's own note to a colleague.
   */
  legal_approval: {
    userIds: Types.ObjectId[];
    key: string;
    title: string;
    note: string | null;
    sentBack: boolean;
  };
}

interface Content {
  readonly title: string;
  readonly body: string | null;
  readonly link: string | null;
}

interface Recipients {
  readonly users: Types.ObjectId[];
  readonly emails: string[];
  readonly channels: { email: boolean; bell: boolean };
}

const BOTH = { email: true, bell: true } as const;

/** Who handled each form before routing existed, and still does when nobody is set. */
const FALLBACK_ROLE: Partial<Record<NotificationType, UserRole>> = {
  new_booking: 'business_dev',
  new_message: 'business_dev',
  new_application: 'hr',
};

const plural = (count: number, one: string, many: string): string =>
  `${String(count)} ${count === 1 ? one : many}`;

async function officeLabel(officeId: Types.ObjectId | null): Promise<string | null> {
  if (officeId === null) return null;
  const office = await Office.findById(officeId).select('name').lean<{ name: string } | null>();
  return office === null ? null : `${office.name} office`;
}

async function contentFor<E extends NotificationType>(
  event: E,
  payload: NotifyPayloads[E]
): Promise<Content> {
  // Narrowed by hand: TypeScript does not correlate `event` with `payload`.
  const p: unknown = payload;
  switch (event) {
    case 'new_booking': {
      const booking = p as NotifyPayloads['new_booking'];
      return {
        title:
          booking.bookingId === undefined
            ? `New mandate enquiry ${booking.reference}`
            : `New booking ${booking.reference}`,
        body: await officeLabel(booking.officeId),
        link:
          booking.bookingId === undefined
            ? `/enquiries/${booking.enquiryId?.toHexString() ?? ''}`
            : `/bookings/${booking.bookingId.toHexString()}`,
      };
    }
    case 'new_message': {
      const message = p as NotifyPayloads['new_message'];
      return {
        title: `New message ${message.reference}`,
        body: null,
        link: `/messages/${message.messageId.toHexString()}`,
      };
    }
    case 'new_application': {
      const application = p as NotifyPayloads['new_application'];
      return {
        title: `New job application ${application.reference}`,
        body: null,
        link: `/applications/${application.applicationId.toHexString()}`,
      };
    }
    case 'review_requested': {
      const review = p as NotifyPayloads['review_requested'];
      return {
        title: 'A post is waiting for review',
        body: review.title,
        link: `/content/insights/${review.insightId.toHexString()}`,
      };
    }
    case 'comment_mention': {
      const mention = p as NotifyPayloads['comment_mention'];
      return { title: 'You were mentioned in a comment', body: mention.where, link: mention.link };
    }
    case 'legal_approval': {
      const approval = p as NotifyPayloads['legal_approval'];
      return {
        title: approval.sentBack
          ? `${approval.title}: your change was sent back`
          : `${approval.title} is waiting for your approval`,
        body: approval.note,
        link: `/legal/${approval.key}`,
      };
    }
    case 'ai_unanswered': {
      const ai = p as NotifyPayloads['ai_unanswered'];
      return {
        title: `${plural(ai.count, 'question', 'questions')} the AI assistant could not answer`,
        body: null,
        link: '/ai/questions',
      };
    }
    default: {
      const upload = p as NotifyPayloads['upload_failed'];
      return {
        title: `${plural(upload.fileCount, 'file', 'files')} failed to upload`,
        body: null,
        link: '/media',
      };
    }
  }
}

async function liveRouting(): Promise<Partial<ISettingsNotifications>> {
  const settings = await Settings.findOne({ key: 'site' })
    .select('notifications')
    .lean<{ notifications?: ISettingsNotifications } | null>();
  return settings?.notifications ?? {};
}

const fromRoute = (route: INotificationRoute | undefined): Recipients => ({
  users: route?.users ?? [],
  emails: route?.emails ?? [],
  channels: { email: route?.channels.email !== false, bell: route?.channels.bell !== false },
});

const nobody = (recipients: Recipients): boolean =>
  recipients.users.length === 0 && recipients.emails.length === 0;

async function recipientsFor<E extends NotificationType>(
  event: E,
  payload: NotifyPayloads[E]
): Promise<Recipients> {
  let configured: Recipients = { users: [], emails: [], channels: BOTH };

  if (event === 'new_booking') {
    const { officeId } = payload as NotifyPayloads['new_booking'];
    const routing = await liveRouting();
    const entry =
      officeId === null
        ? undefined
        : routing.bookingsByOffice?.find((route) => route.office.equals(officeId));
    configured = fromRoute(entry);
  } else if (event === 'new_message') {
    configured = fromRoute((await liveRouting()).messages);
  } else if (event === 'review_requested') {
    const { reviewerIds } = payload as NotifyPayloads['review_requested'];
    const route = fromRoute((await liveRouting()).reviews);
    configured = { ...route, users: [...reviewerIds, ...route.users] };
  } else if (event === 'ai_unanswered') {
    configured = fromRoute((await liveRouting()).unansweredAi);
  } else if (event === 'comment_mention') {
    configured = {
      users: (payload as NotifyPayloads['comment_mention']).userIds,
      emails: [],
      channels: BOTH,
    };
  } else if (event === 'legal_approval') {
    configured = {
      users: (payload as NotifyPayloads['legal_approval']).userIds,
      emails: [],
      channels: BOTH,
    };
  } else if (event === 'upload_failed') {
    configured = {
      users: [(payload as NotifyPayloads['upload_failed']).userId],
      emails: [],
      channels: BOTH,
    };
  }

  const role = FALLBACK_ROLE[event];
  if (role === undefined || !nobody(configured)) return configured;

  const holders = await User.find({ role, isActive: true })
    .select('_id')
    .lean<{ _id: Types.ObjectId }[]>();
  return { users: holders.map((user) => user._id), emails: [], channels: BOTH };
}

interface Recipient {
  _id: Types.ObjectId;
  email?: string | null;
  notificationPreferences?: Partial<Record<string, unknown>>;
}

/** Tell whoever should hear about `event`, by the channels they chose. */
export async function notify<E extends NotificationType>(
  event: E,
  payload: NotifyPayloads[E]
): Promise<void> {
  try {
    const [content, recipients] = await Promise.all([
      contentFor(event, payload),
      recipientsFor(event, payload),
    ]);

    const users = await User.find({ _id: { $in: recipients.users }, isActive: true })
      .select('email notificationPreferences')
      .lean<Recipient[]>();

    const bell: Types.ObjectId[] = [];
    const emails = new Set<string>();

    for (const user of users) {
      // Only My account's four kinds can be turned off (ADR-131).
      if (user.notificationPreferences?.[event] === false) continue;
      if (recipients.channels.bell) bell.push(user._id);
      if (recipients.channels.email && user.email) emails.add(user.email.toLowerCase());
    }
    if (recipients.channels.email) {
      for (const email of recipients.emails) emails.add(email.toLowerCase());
    }

    if (bell.length > 0) {
      await Notification.insertMany(bell.map((user) => ({ user, type: event, ...content })));
    }

    const mail = notificationMail(content);
    await Promise.all([...emails].map((to) => sendMail({ to, ...mail })));

    if (bell.length === 0 && emails.size === 0) {
      logger.warn({ event }, 'nobody is set to hear about this; nobody was told');
    }
  } catch (error: unknown) {
    logger.error({ err: error, event }, 'failed to send a notification');
  }
}
