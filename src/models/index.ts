/**
 * Registers every model with Mongoose.
 *
 * The one exception to "no barrel files": `scripts/sync-indexes.ts` and the
 * media-reference guard both need to enumerate models, and a `ref: 'Media'`
 * only resolves once the target model has been registered. Importing this once
 * at startup makes registration order explicit rather than incidental.
 */
export { Media } from './media.model.js';
export { PracticeArea } from './practice-area.model.js';
export { Person } from './person.model.js';
export { Office } from './office.model.js';
export { Insight } from './insight.model.js';
export { Industry } from './industry.model.js';
export { RecognitionDirectory } from './recognition-directory.model.js';
export { Award } from './award.model.js';
export { LegalPage } from './legal-page.model.js';
export { Faq } from './faq.model.js';
export { Job } from './job.model.js';
export { CustomPage } from './custom-page.model.js';
export { Page } from './page.model.js';
export { Settings } from './settings.model.js';
export { User } from './user.model.js';
export { Role } from './role.model.js';
export { RefreshToken } from './refresh-token.model.js';
export { AccountToken } from './account-token.model.js';
export { AuditLog } from './audit-log.model.js';
export { Draft } from './draft.model.js';
export { Version } from './version.model.js';
export { Trash } from './trash.model.js';
export { Enquiry } from './enquiry.model.js';
export { Message } from './message.model.js';
export { Application } from './application.model.js';
export { NewsletterSubscriber } from './newsletter-subscriber.model.js';
export { PrivacyRequest } from './privacy-request.model.js';
export { PrivacySettings } from './privacy-settings.model.js';
export { Notification } from './notification.model.js';
export { Redirect } from './redirect.model.js';
export { GuestAuthor } from './guest-author.model.js';
export { MediaFolder } from './media-folder.model.js';
export { LinkReport } from './link-report.model.js';
export { InsightCategory } from './insight-category.model.js';
export { Topic } from './topic.model.js';
export { Booking } from './booking.model.js';
export { BookingLawyer } from './booking-lawyer.model.js';
export { BookingSettings } from './booking-settings.model.js';
export { Cause } from './cause.model.js';
export { Partner } from './partner.model.js';
export { Story } from './story.model.js';
export { ProBonoHighlight } from './pro-bono-highlight.model.js';
