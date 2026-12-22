import { Schema, model } from 'mongoose';
import type { Model } from 'mongoose';
import type { INewsletterSubscriber } from '../interfaces/newsletter-subscriber.interface.js';
import { consentSchema } from './schemas/consent.schema.js';
import { SUBSCRIBER_STATUSES } from '../constants/enums.js';

/**
 * The newsletter mailing list (ADR-067).
 *
 * One record per address. Leaving keeps only a one-way fingerprint of the
 * address, marked `unsubscribed` (ADR-159); the firm removing it deletes it.
 * There is no TTL: unlike a form submission, the purpose lasts as long as the
 * subscription does.
 */
function isSubscribed(this: INewsletterSubscriber): boolean {
  return this.status === 'subscribed';
}

const newsletterSubscriberSchema = new Schema<INewsletterSubscriber>(
  {
    // Gone once they leave; `emailHash` stands in (ADR-159).
    email: { type: String, required: isSubscribed, trim: true, lowercase: true, maxlength: 254 },
    emailHash: { type: String, maxlength: 64 },
    status: { type: String, required: true, enum: SUBSCRIBER_STATUSES, default: 'subscribed' },
    unsubscribedAt: { type: Date, default: null },
    signedUpOn: { type: String, default: null, trim: true, maxlength: 120 },
    consent: { type: consentSchema, required: isSubscribed },
    ipHash: { type: String, required: isSubscribed, maxlength: 64 },
    userAgent: { type: String, default: null, maxlength: 400 },
  },
  { timestamps: true, strict: 'throw' }
);

// One record per address, and per fingerprint; a fingerprint record has no address.
newsletterSubscriberSchema.index(
  { email: 1 },
  { unique: true, partialFilterExpression: { email: { $type: 'string' } } }
);
newsletterSubscriberSchema.index(
  { emailHash: 1 },
  { unique: true, partialFilterExpression: { emailHash: { $type: 'string' } } }
);
newsletterSubscriberSchema.index({ createdAt: -1 });
newsletterSubscriberSchema.index({ status: 1, createdAt: -1 });

export const NewsletterSubscriber: Model<INewsletterSubscriber> = model<INewsletterSubscriber>(
  'NewsletterSubscriber',
  newsletterSubscriberSchema
);
