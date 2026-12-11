import type { PrivacyFindResult, PrivacyOverview, PrivacyRequestAdmin } from '../types/api.js';
import type {
  FoundData,
  PrivacyOverviewSource,
  PrivacyRequestDoc,
} from '../interfaces/privacy-request.interface.js';

/** Privacy and data (T5, ADR-144). Nothing here names the person beyond what was found. */

export const toPrivacyOverview = (source: PrivacyOverviewSource): PrivacyOverview => ({
  retention: { ...source.retention },
  consentLog: { ...source.consentLog },
});

const lawyerName = (booking: FoundData['bookings'][number]): string | null => {
  const person = booking.lawyer?.person;
  if (!person) return null;
  const prefix = person.honorific === 'Dr.' ? 'Dr. ' : '';
  return `${prefix}${person.firstName} ${person.lastName}`;
};

export function toPrivacyFindResult(found: FoundData): PrivacyFindResult {
  return {
    bookings: found.bookings.map((booking) => ({
      id: booking._id.toHexString(),
      reference: booking.reference,
      startsAt: booking.startsAt.toISOString(),
      lawyer: lawyerName(booking),
    })),
    messages: found.messages.map((message) => ({
      id: message._id.toHexString(),
      reference: message.reference,
      subject: message.subject ?? null,
      createdAt: message.createdAt.toISOString(),
    })),
    enquiries: found.enquiries.map((enquiry) => ({
      id: enquiry._id.toHexString(),
      reference: enquiry.reference,
      createdAt: enquiry.createdAt.toISOString(),
    })),
    subscribers: found.subscribers.map((subscriber) => ({
      id: subscriber._id.toHexString(),
      status: subscriber.status,
      joinedAt: subscriber.createdAt.toISOString(),
    })),
    consentLog: [
      ...found.bookings.map((booking) => ({
        source: 'booking' as const,
        consent: booking.consent,
      })),
      ...found.subscribers.map((subscriber) => ({
        source: 'subscriber' as const,
        consent: subscriber.consent,
      })),
    ].map(({ source, consent }) => ({
      source,
      textVersion: consent.textVersion,
      at: consent.at.toISOString(),
    })),
    total:
      found.bookings.length +
      found.messages.length +
      found.enquiries.length +
      found.subscribers.length,
  };
}

export const toPrivacyRequestAdmin = (doc: PrivacyRequestDoc): PrivacyRequestAdmin => ({
  id: doc._id.toHexString(),
  kind: doc.kind,
  note: doc.note ?? null,
  records: {
    bookings: doc.records.bookings,
    messages: doc.records.messages,
    enquiries: doc.records.enquiries,
    subscribers: doc.records.subscribers,
  },
  byName: doc.byName ?? null,
  createdAt: doc.createdAt.toISOString(),
});
