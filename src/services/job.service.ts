import type { Types } from 'mongoose';
import { Job, Page } from '../models/index.js';
import { NotFoundError } from '../core/errors.js';
import { publishedFilter, publishedPopulate } from '../helpers/published-filter.helper.js';
import type { PreviewOptions } from '../helpers/published-filter.helper.js';
import { startOfWatDay } from '../helpers/job-closing.helper.js';
import type { IJob } from '../interfaces/job.interface.js';
import type { IPracticeArea } from '../interfaces/practice-area.interface.js';
import type { IOffice } from '../interfaces/office.interface.js';

export type JobDoc = Omit<IJob, 'practiceArea' | 'office'> & {
  _id: Types.ObjectId;
  practiceArea: (IPracticeArea & { _id: Types.ObjectId }) | null;
  office: (IOffice & { _id: Types.ObjectId }) | null;
};

/**
 * A vacancy is public only while it is open and, when it closes itself, until
 * 23:59 WAT on its closing date (ADR-088). Both conditions are part of the
 * query rather than a post-filter, so pagination and counts stay correct.
 */
const openFilter = (options: PreviewOptions): Record<string, unknown> => ({
  ...publishedFilter(options),
  isOpen: true,
  $or: [
    { autoClose: false },
    { closingDate: null },
    { closingDate: { $gte: startOfWatDay(new Date()) } },
  ],
});

/**
 * How many live roles closed themselves in `[since, now)`: those whose closing
 * date ended in Lagos in that window. The careers pages are revalidated when
 * any did (ADR-088).
 */
export async function countJobsClosedBetween(since: Date, now: Date): Promise<number> {
  const from = startOfWatDay(since);
  const to = startOfWatDay(now);
  if (from.getTime() >= to.getTime()) return 0;

  return Job.countDocuments({
    status: 'published',
    isOpen: true,
    autoClose: { $ne: false },
    closingDate: { $gte: from, $lt: to },
  });
}

/** The careers page's HR email, as live (C4, ADR-134). */
export async function careersHrEmail(): Promise<string | null> {
  const page = await Page.findOne({ key: 'careers' })
    .select('jobsSection.emptyState.email')
    .lean<{ jobsSection?: { emptyState?: { email?: string | null } | null } } | null>();
  return page?.jobsSection?.emptyState?.email ?? null;
}

export async function listJobs(options: PreviewOptions = {}): Promise<JobDoc[]> {
  return Job.find(openFilter(options))
    .populate(publishedPopulate('practiceArea', options))
    .populate(publishedPopulate('office', options))
    .sort({ order: 1, createdAt: -1 })
    .lean<JobDoc[]>();
}

export async function getJobById(id: string, options: PreviewOptions = {}): Promise<JobDoc> {
  const job = await Job.findOne({ _id: id, ...openFilter(options) })
    .populate(publishedPopulate('practiceArea', options))
    .populate(publishedPopulate('office', options))
    .lean<JobDoc | null>();

  if (!job) throw new NotFoundError('Job');
  return job;
}
