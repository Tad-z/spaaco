import { Schema, model } from 'mongoose';
import type { Model } from 'mongoose';
import type { ILegalPage } from '../interfaces/legal-page.interface.js';
import { CONTENT_STATUSES } from '../constants/enums.js';

/**
 * Legal pages: one document per key (ADR-057, ADR-089).
 *
 * A singleton like a page, edited whole with a revision, but with a status,
 * because a law firm must be able to withdraw a legal text it has not
 * approved. New ones come from the legal template; none is deleted.
 *
 * `sections` is validated by the write schema, which also renders `body` from
 * it, so the model stores it as given.
 */
const legalPageSchema = new Schema<ILegalPage>(
  {
    key: {
      type: String,
      required: true,
      unique: true,
      match: /^[a-z0-9]+(?:-[a-z0-9]+)*$/,
      maxlength: 40,
    },
    title: { type: String, required: true, trim: true, maxlength: 200 },
    /** Sanitised HTML, rendered from `sections` when there are any. */
    body: { type: String, default: '', maxlength: 80_000 },
    sections: { type: Schema.Types.Mixed, default: () => [] },
    noindex: { type: Boolean, default: true },
    publishedAt: { type: Date, default: null },
    /** Server-owned: set by "Send for approval", never by a PUT (ADR-090). */
    approval: {
      type: new Schema(
        {
          approver: { type: Schema.Types.ObjectId, ref: 'User', required: true },
          approverName: { type: String, required: true },
          requestedBy: { type: Schema.Types.ObjectId, ref: 'User', default: null },
          requestedByName: { type: String, default: null },
          note: { type: String, default: null, maxlength: 1000 },
          requestedAt: { type: Date, required: true },
        },
        { _id: false, strict: 'throw' }
      ),
      default: null,
    },
    status: { type: String, required: true, enum: CONTENT_STATUSES.values, default: 'draft' },
    revision: { type: Number, default: 0 },
  },
  { timestamps: true, strict: 'throw' }
);

legalPageSchema.pre('save', function (next) {
  if (!this.isNew) this.revision += 1;
  next();
});

legalPageSchema.set('toJSON', {
  versionKey: false,
  transform: (_doc, ret) => {
    const { _id, __v, ...rest } = ret;
    return { ...rest, id: _id.toHexString() };
  },
});

export const LegalPage: Model<ILegalPage> = model<ILegalPage>('LegalPage', legalPageSchema);
