import type { PrivacyFindResult, PrivacyOverview, PrivacyRequestAdmin } from '../types/api.js';
import { toCsv } from '../helpers/csv.helper.js';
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
      ...found.subscribers.flatMap((subscriber) =>
        subscriber.consent ? [{ source: 'subscriber' as const, consent: subscriber.consent }] : []
      ),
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

/** One CSV row per value: the place, the record, the field and its value. */
type CsvRow = [string, string, string, string];

/** A record's values by dotted field name, e.g. `consent.textVersion`, `notes.0.body`. */
function flatten(value: unknown, path: string, into: [string, string][]): void {
  if (Array.isArray(value)) {
    if (value.length === 0) into.push([path, '']);
    value.forEach((item, index) => {
      flatten(item, `${path}.${String(index)}`, into);
    });
  } else if (typeof value === 'object' && value !== null) {
    for (const [key, item] of Object.entries(value)) {
      flatten(item, path === '' ? key : `${path}.${key}`, into);
    }
  } else if (typeof value === 'string') {
    into.push([path, value]);
  } else if (typeof value === 'number' || typeof value === 'boolean') {
    into.push([path, String(value)]);
  } else {
    into.push([path, '']);
  }
}

/**
 * T5's "Export a copy" as one CSV (ADR-159): `source` (bookings, messages,
 * enquiries, subscribers), `record` (its reference, or its id), `field` and
 * `value`, a row per value, so every kind of record fits one sheet.
 */
export function toPersonalDataCsv(data: Readonly<Record<string, readonly unknown[]>>): string {
  const rows: CsvRow[] = [];
  for (const [source, records] of Object.entries(data)) {
    for (const record of records) {
      const fields: [string, string][] = [];
      flatten(record, '', fields);
      const ref = fields.find(([field]) => field === 'reference') ??
        fields.find(([field]) => field === '_id') ?? ['', ''];
      for (const [field, value] of fields) rows.push([source, ref[1], field, value]);
    }
  }
  return toCsv(['source', 'record', 'field', 'value'], rows);
}
