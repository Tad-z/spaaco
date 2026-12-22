import type { Types } from 'mongoose';
import { config } from '../config/env.js';
import { DEFAULT_MESSAGE_OFFICE_SLUG } from '../config/constants.js';
import { ValidationError } from '../core/errors.js';
import { logger } from '../core/logger.js';
import { hashIp } from '../helpers/hash.helper.js';
import { generateReference } from '../helpers/reference.helper.js';
import type { ReferencePrefix } from '../helpers/reference.helper.js';
import { Enquiry, Message, Office, PracticeArea, Settings } from '../models/index.js';
import { verifyCaptcha } from './captcha.service.js';
import { sendMail } from './notify.service.js';
import { notify } from './notification.service.js';
import { acknowledgementEmail } from '../templates/emails/submission.template.js';
import type { SubmissionKind } from '../templates/emails/submission.template.js';
import type { EnquiryBody, MessageBody } from '../validators/submission.validator.js';

/**
 * The two JSON forms.
 *
 * Personal data throughout; `.claude/rules/submissions.md` is the specification
 * for most of what happens here. The order is deliberate: honeypot, then
 * captcha, then store, then mail. Each step that can reject does so before
 * anything is written.
 */

export interface RequestContext {
  /** The caller's address, hashed immediately and never stored raw. */
  readonly ip: string;
  readonly userAgent?: string | undefined;
}

export interface SubmissionResult {
  readonly reference: string;
}

/** The column width in every submission model. */
export const USER_AGENT_MAX = 400;

/** A bot filled the hidden field. */
export const isBot = (website: string | undefined): boolean =>
  website !== undefined && website.trim() !== '';

/**
 * The firm's own name, for the sign-off on an acknowledgement.
 *
 * Read from settings rather than hardcoded, because the firm can change it and
 * an email signed with a stale name is exactly the sort of small wrongness
 * nobody notices until a client does.
 */
export async function firmName(): Promise<string> {
  const settings = await Settings.findOne({ key: 'site' })
    .select('firmName')
    .lean<{ firmName: string } | null>();

  return settings?.firmName ?? 'S. P. A. Ajibade & Co.';
}

export const firstNameOf = (fullName: string): string =>
  fullName.trim().split(/\s+/)[0] ?? fullName;

/**
 * Verify the token, or fail with the field named.
 *
 * A captcha failure is a 400 on `turnstileToken` rather than a 403: from the
 * frontend's point of view the token it sent was not acceptable, and the form
 * should re-challenge and resubmit.
 */
export async function requireHuman(token: string, ip: string): Promise<void> {
  if (await verifyCaptcha(token, ip)) return;

  throw new ValidationError('The bot check did not pass. Please try again.', [
    { path: 'turnstileToken', message: 'verification failed' },
  ]);
}

/**
 * Thank the submitter, quoting their reference.
 *
 * The firm is told separately, through `notify` (ADR-081): the bell and email
 * of whoever Site settings route the form to, or the role that handles it when
 * nobody is set. Every failure inside `sendMail` is already swallowed — the
 * submission is stored by this point and must not be undone by a mail
 * provider having a bad afternoon.
 */
async function acknowledge(
  kind: SubmissionKind,
  reference: string,
  submitter: { email: string; fullName: string }
): Promise<void> {
  await sendMail({
    to: submitter.email,
    ...acknowledgementEmail(kind, reference, firstNameOf(submitter.fullName), await firmName()),
  });
}

/**
 * Create the record, retrying once if the reference collided.
 *
 * ~1.5 billion references makes a collision rare, not impossible, and the
 * unique index turns one into a 500 on a perfectly good submission. One retry
 * makes the odds of a visible failure vanishingly small.
 */
export async function createWithReference<T>(
  prefix: ReferencePrefix,
  create: (reference: string) => Promise<T>
): Promise<T> {
  try {
    return await create(generateReference(prefix));
  } catch (error: unknown) {
    if (!isDuplicateKey(error)) throw error;

    logger.warn({ prefix }, 'reference collided; retrying with a new one');
    return create(generateReference(prefix));
  }
}

export const isDuplicateKey = (error: unknown): boolean =>
  error instanceof Error && 'code' in error && (error as { code: unknown }).code === 11000;

/** What every stored submission carries about its sender and their consent. */
export function envelope(
  reference: string,
  body: { consentTextVersion: string },
  context: RequestContext
): Record<string, unknown> {
  return {
    reference,
    consent: { given: true, textVersion: body.consentTextVersion, at: new Date() },
    ipHash: hashIp(context.ip, config.IP_HASH_SALT),
    // Truncated to the column width rather than passed through. A longer
    // header made Mongoose reject the whole document, which lost the
    // submission — and for an application, after the CV had already been
    // stored — and put the raw header into the log and the error report
    // through Mongoose's message template.
    userAgent: context.userAgent?.slice(0, USER_AGENT_MAX) ?? null,
  };
}

export async function submitEnquiry(
  body: EnquiryBody,
  context: RequestContext
): Promise<SubmissionResult> {
  if (isBot(body.website)) return silentlyAccept('ENQ');

  await requireHuman(body.turnstileToken, context.ip);

  // Resolved to ids so the dashboard can link them; an unknown slug is simply
  // dropped rather than refused, since the visitor's enquiry still stands.
  const [area, office] = await Promise.all([
    body.practiceArea === undefined
      ? null
      : PracticeArea.findOne({ slug: body.practiceArea }).select('_id').lean<{
          _id: Types.ObjectId;
        } | null>(),
    body.preferredOffice === undefined
      ? null
      : Office.findById(body.preferredOffice).select('_id').lean<{ _id: Types.ObjectId } | null>(),
  ]);

  const created = await createWithReference('ENQ', (reference) =>
    Enquiry.create({
      ...envelope(reference, body, context),
      fullName: body.fullName,
      organization: body.organization ?? null,
      email: body.email,
      phone: body.phone ?? null,
      practiceArea: area?._id ?? null,
      preferredOffice: office?._id ?? null,
      summary: body.summary,
    })
  );

  logger.info({ reference: created.reference, form: 'enquiry' }, 'submission received');

  await notify('new_enquiry', {
    reference: created.reference,
    enquiryId: created._id,
    officeId: office?._id ?? null,
  });
  await acknowledge('enquiry', created.reference, body);

  return { reference: created.reference };
}

export async function submitMessage(
  body: MessageBody,
  context: RequestContext
): Promise<SubmissionResult> {
  if (isBot(body.website)) return silentlyAccept('MSG');

  await requireHuman(body.turnstileToken, context.ip);

  // Messages go to the Lagos office until forwarded (M1, ADR-141).
  const office = await Office.findOne({ slug: DEFAULT_MESSAGE_OFFICE_SLUG })
    .select('_id')
    .lean<{ _id: Types.ObjectId } | null>();

  const created = await createWithReference('MSG', (reference) =>
    Message.create({
      ...envelope(reference, body, context),
      fullName: body.fullName,
      email: body.email,
      phone: body.phone ?? null,
      subject: body.subject ?? null,
      message: body.message,
      sentFrom: body.sentFrom ?? null,
      office: office?._id ?? null,
    })
  );

  logger.info({ reference: created.reference, form: 'message' }, 'submission received');

  await notify('new_message', { reference: created.reference, messageId: created._id });
  await acknowledge('message', created.reference, body);

  return { reference: created.reference };
}

/**
 * What a bot gets: a well-formed reference, and nothing else happening.
 *
 * Returning 201 with a real-looking reference is the point. A bot told it was
 * caught retries without the honeypot field; a bot told it succeeded moves on.
 * Nothing is stored and no mail is sent, so the cost is a random string.
 */
function silentlyAccept(prefix: ReferencePrefix): SubmissionResult {
  const reference = generateReference(prefix);
  logger.info({ reference, outcome: 'honeypot' }, 'submission discarded');

  return { reference };
}
