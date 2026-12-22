import type { EnquiryAdmin, MessageAdmin, SubmissionConsent } from '../types/api.js';
import type { IConsent } from '../interfaces/enquiry.interface.js';
import type {
  OfficeRefDoc,
  PopulatedEnquiry,
  PopulatedMessage,
  PracticeAreaRefDoc,
  UserRefDoc,
} from '../interfaces/populated-submission.interface.js';

/**
 * Submissions as the dashboard shows them.
 *
 * These serializers are as much about omission as about shape. `ipHash` and
 * `userAgent` are stored for abuse investigation and never returned — they
 * help nobody reading an enquiry, and every copy of personal data is a copy
 * that can leak.
 *
 * The return types come from the contract and the arguments from the models,
 * so a field added to either side fails to compile rather than quietly
 * disappearing from a payload.
 */

const ISO = (value: Date): string => value.toISOString();

const consentOf = (consent: IConsent): SubmissionConsent => ({
  given: true,
  textVersion: consent.textVersion,
  at: ISO(consent.at),
});

const practiceAreaRef = (
  doc: PracticeAreaRefDoc
): { id: string; slug: string; title: string; shortLabel: string } => ({
  id: doc._id.toString(),
  slug: doc.slug,
  title: doc.title,
  shortLabel: doc.shortLabel,
});

const officeRef = (doc: OfficeRefDoc): { id: string; slug: string; name: string } => ({
  id: doc._id.toString(),
  slug: doc.slug,
  name: doc.name,
});

const actorRef = (doc: UserRefDoc): { id: string; name: string } => ({
  id: doc._id.toString(),
  name: doc.name,
});

/**
 * A populated reference, or null.
 *
 * `populate` leaves an unresolved reference as a bare ObjectId — which happens
 * when an office or practice area is deleted — so anything without the fields
 * we asked for is treated as absent rather than serialised half-formed.
 */
function refOf<D extends { _id: unknown }, T>(
  value: D | null | undefined,
  shape: (doc: D) => T
): T | null {
  if (value === null || value === undefined) return null;
  if (!('_id' in value)) return null;

  return shape(value);
}

export function toEnquiryAdmin(doc: PopulatedEnquiry): EnquiryAdmin {
  return {
    id: doc._id.toString(),
    reference: doc.reference,
    fullName: doc.fullName,
    email: doc.email,
    phone: doc.phone ?? null,
    organization: doc.organization ?? null,
    practiceArea: refOf(doc.practiceArea, practiceAreaRef),
    preferredOffice: refOf(doc.preferredOffice, officeRef),
    summary: doc.summary,
    consent: consentOf(doc.consent),
    status: doc.status,
    assignedTo: refOf(doc.assignedTo, actorRef),
    createdAt: ISO(doc.createdAt),
  };
}

export function toMessageAdmin(doc: PopulatedMessage): MessageAdmin {
  return {
    id: doc._id.toString(),
    reference: doc.reference,
    fullName: doc.fullName,
    email: doc.email,
    phone: doc.phone ?? null,
    subject: doc.subject ?? null,
    message: doc.message,
    sentFrom: doc.sentFrom ?? null,
    consent: consentOf(doc.consent),
    status: doc.status,
    office: refOf(doc.office, officeRef),
    replies: (doc.replies ?? []).map((reply) => ({
      id: String(reply._id),
      text: reply.text,
      from: reply.from,
      byName: reply.byName ?? null,
      at: ISO(reply.at),
    })),
    forwards: (doc.forwards ?? []).map((forward) => ({
      id: String(forward._id),
      office: refOf(forward.office, officeRef),
      note: forward.note ?? null,
      toldSender: forward.toldSender,
      byName: forward.byName ?? null,
      at: ISO(forward.at),
    })),
    assignedTo: refOf(doc.assignedTo, actorRef),
    createdAt: ISO(doc.createdAt),
  };
}
