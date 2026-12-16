import type { Model, Types } from 'mongoose';
import { config } from '../config/env.js';
import { NotFoundError } from '../core/errors.js';
import { recentAccountLinks, type AccountLinkMail } from '../integrations/mailer/log.driver.js';
import {
  Award,
  Cause,
  CustomPage,
  Faq,
  GuestAuthor,
  Industry,
  Insight,
  InsightCategory,
  Job,
  LegalPage,
  Media,
  MediaFolder,
  Office,
  Page,
  Person,
  Partner,
  PracticeArea,
  ProBonoHighlight,
  RecognitionDirectory,
  Redirect,
  Settings,
  Story,
} from '../models/index.js';
import { recordOrThrow } from './audit.service.js';
import type { IntegrationStatus } from '../types/api.js';

/**
 * T1's "Export and backup" and T4's integrations list (ADR-144).
 */

/**
 * Everything the site shows, by collection. Personal data stays out:
 * submissions, bookings, subscribers, accounts and the logs are not content.
 */
const CONTENT: Record<string, Model<unknown>> = {
  pages: Page as unknown as Model<unknown>,
  settings: Settings as unknown as Model<unknown>,
  legalPages: LegalPage as unknown as Model<unknown>,
  customPages: CustomPage as unknown as Model<unknown>,
  practiceAreas: PracticeArea as unknown as Model<unknown>,
  people: Person as unknown as Model<unknown>,
  guestAuthors: GuestAuthor as unknown as Model<unknown>,
  insights: Insight as unknown as Model<unknown>,
  insightCategories: InsightCategory as unknown as Model<unknown>,
  jobs: Job as unknown as Model<unknown>,
  offices: Office as unknown as Model<unknown>,
  faqs: Faq as unknown as Model<unknown>,
  awards: Award as unknown as Model<unknown>,
  industries: Industry as unknown as Model<unknown>,
  recognitionDirectories: RecognitionDirectory as unknown as Model<unknown>,
  stories: Story as unknown as Model<unknown>,
  causes: Cause as unknown as Model<unknown>,
  partners: Partner as unknown as Model<unknown>,
  proBonoHighlights: ProBonoHighlight as unknown as Model<unknown>,
  redirects: Redirect as unknown as Model<unknown>,
  media: Media as unknown as Model<unknown>,
  mediaFolders: MediaFolder as unknown as Model<unknown>,
};

export async function exportAllContent(context: {
  actorId: Types.ObjectId;
}): Promise<Record<string, unknown>> {
  const entries = await Promise.all(
    Object.entries(CONTENT).map(
      async ([name, model]) => [name, await model.find().select('-__v').lean()] as const
    )
  );
  const content = Object.fromEntries(entries) as Record<string, unknown[]>;

  await recordOrThrow({
    action: 'content.export',
    entity: 'content',
    actor: context.actorId,
    meta: Object.fromEntries(entries.map(([name, rows]) => [name, rows.length])),
  });

  return { exportedAt: new Date().toISOString(), ...content };
}

/**
 * The test mailbox (ADR-146): invite and reset links the log mailer would have
 * sent. Only while email is off and outside production; otherwise a 404.
 */
export function listTestMailbox(): readonly AccountLinkMail[] {
  if (config.MAILER_DRIVER !== 'log' || config.NODE_ENV === 'production') {
    throw new NotFoundError('Test mailbox');
  }
  return recentAccountLinks();
}

/** Read from the configuration: only Cloudinary can be connected so far. */
export async function listIntegrations(): Promise<IntegrationStatus[]> {
  const cloudinary = config.STORAGE_PUBLIC_DRIVER === 'cloudinary';
  return [
    {
      key: 'cloudinary',
      name: 'Cloudinary',
      connected: cloudinary,
      files: await Media.countDocuments(),
    },
    { key: 'email_platform', name: 'Email platform', connected: false, files: null },
    { key: 'microsoft_365', name: 'Microsoft 365 calendar', connected: false, files: null },
    { key: 'analytics', name: 'Analytics', connected: false, files: null },
  ];
}
