import { z } from 'zod';
import { objectId, slug } from './common.validator.js';
import { APPLICATION_STATUSES, SUBMISSION_STATUSES } from '../constants/enums.js';
import { PAGINATION } from '../config/constants.js';

/**
 * The public form bodies.
 *
 * Every field is untrusted input from an unauthenticated visitor, so the rules
 * are tight and `.strict()` refuses anything not listed — an unexpected field
 * is either a client bug or somebody probing, and neither should be stored.
 *
 * Nothing here is sanitised as HTML, because none of it is ever rendered as
 * HTML: submissions are shown in the dashboard as text.
 */

const fullName = z.string().trim().min(2).max(120);
const email = z.string().trim().toLowerCase().email().max(254);

/** E.164 or a Nigerian local format; both are common in the designs. */
const phone = z
  .string()
  .trim()
  .max(20)
  .regex(/^[+0-9 ()-]{7,20}$/, 'phone must be a valid telephone number')
  .optional();

/**
 * Consent is a literal `true`, not a boolean.
 *
 * `false` is not a value this API stores: a record exists because somebody
 * consented. Refusing it here means the model never has to represent
 * "submitted without consent" at all.
 */
const consent = z.literal(true);
const consentTextVersion = z.string().trim().min(1).max(40);
const turnstileToken = z.string().trim().min(1).max(2048);

/**
 * The honeypot.
 *
 * A real browser leaves it empty because it is hidden; a bot fills every field
 * it finds. Unconstrained on purpose — a length limit would answer an
 * over-long value with a 400 naming `website`, which tells the bot the field
 * is inspected. Anything here is discarded by the service, which answers 201
 * and stores nothing.
 */
const website = z.string().optional();

export const enquiryBody = z
  .object({
    fullName,
    email,
    phone,
    organization: z.string().trim().max(160).optional(),
    practiceArea: slug.optional(),
    preferredOffice: objectId.optional(),
    summary: z.string().trim().min(20).max(2000),
    consent,
    consentTextVersion,
    turnstileToken,
    website,
  })
  .strict();

export const messageBody = z
  .object({
    fullName,
    email,
    phone,
    subject: z.string().trim().max(160).optional(),
    message: z.string().trim().min(10).max(2000),
    // Where on the site it was sent from (M1, ADR-141).
    sentFrom: z.string().trim().min(1).max(200).optional(),
    consent,
    consentTextVersion,
    turnstileToken,
    website,
  })
  .strict();

/**
 * The application form, which arrives as multipart.
 *
 * Every field is a string here, because multipart has no types — which is why
 * `consent` is the literal string `"true"` rather than a boolean (ADR-021).
 * The spec says so explicitly, so the frontend does not have to discover it.
 */
export const applicationBody = z
  .object({
    fullName,
    email,
    phone: z
      .string()
      .trim()
      .min(7)
      .max(20)
      .regex(/^[+0-9 ()-]{7,20}$/, 'phone must be a valid telephone number'),
    coverNote: z.string().trim().max(2000).optional(),
    consent: z.literal('true'),
    consentTextVersion,
    turnstileToken,
    website,
  })
  .strict();

export type EnquiryBody = z.infer<typeof enquiryBody>;
export type MessageBody = z.infer<typeof messageBody>;
export type ApplicationBody = z.infer<typeof applicationBody>;

/**
 * The admin side: how a submission is handled, and nothing else.
 *
 * There is no schema here for editing what a submitter wrote, because there is
 * no endpoint for it. `.strict()` means an attempt to send one is a 400 that
 * names the field rather than a silently ignored key.
 */
export const submissionPatch = z
  .object({
    status: z.enum(SUBMISSION_STATUSES.values).optional(),
    assignedTo: objectId.nullable().optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, {
    message: 'at least one field is required',
  });

export const applicationPatch = z.object({ status: z.enum(APPLICATION_STATUSES.values) }).strict();

export const listSubmissionsQuery = z
  .object({
    status: z.enum(SUBMISSION_STATUSES.values).optional(),
    page: z.coerce.number().int().min(1).default(1),
    pageSize: z.coerce.number().int().min(1).max(PAGINATION.maxPageSize).default(20),
  })
  .strict();

export const listApplicationsQuery = z
  .object({
    status: z.enum(APPLICATION_STATUSES.values).optional(),
    job: objectId.optional(),
    page: z.coerce.number().int().min(1).default(1),
    pageSize: z.coerce.number().int().min(1).max(PAGINATION.maxPageSize).default(20),
  })
  .strict();

export type SubmissionPatchBody = z.infer<typeof submissionPatch>;
export type ApplicationPatchBody = z.infer<typeof applicationPatch>;
export type ListSubmissionsQuery = z.infer<typeof listSubmissionsQuery>;
export type ListApplicationsQuery = z.infer<typeof listApplicationsQuery>;
