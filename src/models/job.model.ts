import { Schema, model } from 'mongoose';
import type { Model } from 'mongoose';
import type { IJob } from '../interfaces/job.interface.js';
import { EMPLOYMENT_TYPES, JOB_APPLY_BY, WORK_MODES } from '../constants/enums.js';
import { contentPlugin } from './plugins/content.plugin.js';

const jobSchema = new Schema<IJob>(
  {
    title: { type: String, required: true, trim: true, maxlength: 200 },
    practiceArea: { type: Schema.Types.ObjectId, ref: 'PracticeArea', default: null },
    /** Sanitised HTML. */
    description: { type: String, required: true, maxlength: 20000 },
    /** Sanitised HTML: "What we are looking for" (ADR-088). */
    requirements: { type: String, default: null, maxlength: 20000 },
    experience: { type: String, default: null, trim: true, maxlength: 200 },
    employmentType: { type: String, required: true, enum: EMPLOYMENT_TYPES.values },
    workMode: { type: String, default: 'onsite', enum: WORK_MODES.values },
    office: { type: Schema.Types.ObjectId, ref: 'Office', default: null },
    /** With `autoClose`, the job leaves the site at 23:59 WAT on this date (ADR-088). */
    closingDate: { type: Date, default: null },
    autoClose: { type: Boolean, default: true },
    /** False once closed by hand ("Close role now"). */
    isOpen: { type: Boolean, default: true },
    applyBy: { type: String, default: 'email', enum: JOB_APPLY_BY },
    applyEmail: { type: String, default: null, trim: true, lowercase: true, maxlength: 254 },
    applySubject: { type: String, default: null, trim: true, maxlength: 200 },
    applyUrl: { type: String, default: null, trim: true, maxlength: 2000 },
  },
  { timestamps: true, strict: 'throw' }
);

jobSchema.plugin(contentPlugin, { source: 'title' });

// The careers listing: published, open, not past its closing date.
jobSchema.index({ status: 1, isOpen: 1, closingDate: 1, order: 1 });

export const Job: Model<IJob> = model<IJob>('Job', jobSchema);
