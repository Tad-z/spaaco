import { Schema, model } from 'mongoose';
import type { Model } from 'mongoose';
import type { IGuestAuthor } from '../interfaces/guest-author.interface.js';

const guestAuthorSchema = new Schema<IGuestAuthor>(
  {
    // Unique: a post's byline names the guest, so two guests cannot share one.
    name: { type: String, required: true, unique: true, trim: true, maxlength: 120 },
    organisation: { type: String, default: null, trim: true, maxlength: 160 },
    photo: { type: Schema.Types.ObjectId, ref: 'Media', default: null },
    person: { type: Schema.Types.ObjectId, ref: 'Person', default: null },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
  },
  { timestamps: true, strict: 'throw' }
);

export const GuestAuthor: Model<IGuestAuthor> = model<IGuestAuthor>(
  'GuestAuthor',
  guestAuthorSchema
);
