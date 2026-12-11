import type { Types } from 'mongoose';
import { config } from '../config/env.js';
import { NotFoundError } from '../core/errors.js';
import { Message, Office, User } from '../models/index.js';
import { record } from './audit.service.js';
import { deliverMail, sendMail } from './notify.service.js';
import { firmName, firstNameOf } from './submission.service.js';
import { getSubmission, listSubmissions } from './submission-admin.service.js';
import type { ActorContext } from './submission-admin.service.js';
import { dashboardUrl } from '../templates/emails/notification.template.js';
import {
  messageForwardedToOfficeEmail,
  messageForwardedToSenderEmail,
  messageReplyEmail,
} from '../templates/emails/message.template.js';
import type { PopulatedMessage } from '../interfaces/populated-submission.interface.js';
import type {
  ListMessagesQuery,
  MessageForwardBody,
  MessageReplyBody,
} from '../validators/message.validator.js';

/**
 * Messages in the inbox (M1–M2, ADR-141): the list with its "new" badge, a
 * reply by email kept on the message, and a forward to another office.
 *
 * Personal data throughout: nothing here logs an address or what anybody
 * wrote, and the audit entries record the reference and the action only.
 */

export async function listMessages(
  query: ListMessagesQuery,
  context: ActorContext
): Promise<{ items: PopulatedMessage[]; total: number; newCount: number }> {
  const [{ items, total }, newCount] = await Promise.all([
    listSubmissions('message', query, context),
    Message.countDocuments({ status: 'new' }),
  ]);

  return { items, total, newCount };
}

async function actorName(context: ActorContext): Promise<string | null> {
  if (context.actorId === undefined) return null;
  const user = await User.findById(context.actorId).select('name').lean<{ name: string } | null>();
  return user?.name ?? null;
}

interface OfficeContact {
  _id: Types.ObjectId;
  name: string;
  email?: string | null;
}

/** The display name `MAIL_FROM` carries, so a reply reads as the firm's. */
const senderName = (): string => config.MAIL_FROM.replace(/<[^>]*>/, '').trim();

/**
 * Email the reply, then keep it on the message. The send comes first and a
 * failure throws, so a reply is only ever kept if it went.
 */
export async function replyToMessage(
  id: string,
  body: MessageReplyBody,
  context: ActorContext
): Promise<PopulatedMessage> {
  const message = await Message.findById(id).select('reference email subject office').lean<{
    _id: Types.ObjectId;
    reference: string;
    email: string;
    subject?: string | null;
    office?: Types.ObjectId | null;
  } | null>();
  if (!message) throw new NotFoundError('Message');

  // "Sent from lagosoffice@…" (M1): the office's address when it has one.
  const office = message.office
    ? await Office.findById(message.office).select('email').lean<{ email?: string | null } | null>()
    : null;
  const officeEmail = office?.email ?? null;
  const from = officeEmail === null ? config.MAIL_FROM : `${senderName()} <${officeEmail}>`;

  await deliverMail({
    to: message.email,
    from,
    ...(officeEmail === null ? {} : { replyTo: officeEmail }),
    ...messageReplyEmail(message.subject ?? null, message.reference, body.text),
  });

  await Message.updateOne(
    { _id: message._id },
    {
      $set: { status: 'replied' },
      $push: {
        replies: {
          text: body.text,
          from: officeEmail ?? config.MAIL_FROM,
          by: context.actorId ?? null,
          byName: await actorName(context),
          at: new Date(),
        },
      },
    },
    { runValidators: true }
  );

  await record({
    action: 'message.reply',
    entity: 'message',
    entityId: message._id,
    actor: context.actorId ?? null,
    meta: { reference: message.reference },
  });

  return getSubmission('message', id, context);
}

/**
 * Hand the message to another office. Its email hears the reference, the note
 * and a link; the sender, if asked, hears only which office has it.
 */
export async function forwardMessage(
  id: string,
  body: MessageForwardBody,
  context: ActorContext
): Promise<PopulatedMessage> {
  const [message, office] = await Promise.all([
    Message.findById(id)
      .select('reference fullName email')
      .lean<{ _id: Types.ObjectId; reference: string; fullName: string; email: string } | null>(),
    Office.findById(body.office).select('name email').lean<OfficeContact | null>(),
  ]);
  if (!message) throw new NotFoundError('Message');
  if (!office) throw new NotFoundError('Office');

  const note = body.note ?? null;

  await Message.updateOne(
    { _id: message._id },
    {
      $set: { status: 'forwarded', office: office._id },
      $push: {
        forwards: {
          office: office._id,
          note,
          toldSender: body.tellSender,
          by: context.actorId ?? null,
          byName: await actorName(context),
          at: new Date(),
        },
      },
    },
    { runValidators: true }
  );

  if (office.email) {
    await sendMail({
      to: office.email,
      ...messageForwardedToOfficeEmail(
        message.reference,
        office.name,
        note,
        dashboardUrl(`/messages/${message._id.toHexString()}`)
      ),
    });
  }

  if (body.tellSender) {
    await sendMail({
      to: message.email,
      ...messageForwardedToSenderEmail(
        firstNameOf(message.fullName),
        message.reference,
        office.name,
        await firmName()
      ),
    });
  }

  await record({
    action: 'message.forward',
    entity: 'message',
    entityId: message._id,
    actor: context.actorId ?? null,
    meta: { reference: message.reference, office: office._id.toHexString() },
  });

  return getSubmission('message', id, context);
}

/**
 * Messages saved before ADR-141 carry the old statuses: "in review" is still
 * waiting (new), and "closed" is handled. Idempotent.
 */
export async function migrateMessageStatuses(): Promise<{ toNew: number; toHandled: number }> {
  const [toNew, toHandled] = await Promise.all([
    Message.updateMany({ status: 'in_review' }, { $set: { status: 'new' } }, { strict: false }),
    Message.updateMany({ status: 'closed' }, { $set: { status: 'handled' } }, { strict: false }),
  ]);
  return { toNew: toNew.modifiedCount, toHandled: toHandled.modifiedCount };
}
