import { Router } from 'express';
import { healthRoutes } from './public/health.routes.js';
import { siteRoutes } from './public/site.routes.js';
import { contentRoutes } from './public/content.routes.js';
import { personRoutes } from './public/person.routes.js';
import { insightRoutes } from './public/insight.routes.js';
import { pageRoutes } from './public/page.routes.js';
import { recognitionRoutes } from './public/recognition.routes.js';
import { legalPageRoutes } from './public/legal-page.routes.js';
import { searchRoutes } from './public/search.routes.js';
import { submissionRoutes } from './public/submission.routes.js';
import { newsletterRoutes } from './public/newsletter.routes.js';
import { fileRoutes } from './public/file.routes.js';
import { redirectRoutes } from './public/redirect.routes.js';
import { customPageRoutes } from './public/custom-page.routes.js';
import { bookingRoutes } from './public/booking.routes.js';
import { storyRoutes } from './public/story.routes.js';
import { config } from '../config/env.js';
import { adminAuthRoutes } from './admin/auth.routes.js';
import { adminUserRoutes } from './admin/user.routes.js';
import { adminRoleRoutes } from './admin/role.routes.js';
import { adminContentRoutes } from './admin/content.routes.js';
import { adminSingletonRoutes } from './admin/singleton.routes.js';
import { adminMediaRoutes } from './admin/media.routes.js';
import { adminSubmissionRoutes } from './admin/submission.routes.js';
import { adminNewsletterRoutes } from './admin/newsletter.routes.js';
import { adminVersionRoutes } from './admin/version.routes.js';
import { adminTrashRoutes } from './admin/trash.routes.js';
import { adminNotificationRoutes } from './admin/notification.routes.js';
import { adminSearchRoutes } from './admin/admin-search.routes.js';
import { adminRedirectRoutes } from './admin/redirect.routes.js';
import { adminPeopleRoutes } from './admin/people.routes.js';
import { adminLegalRoutes } from './admin/legal.routes.js';
import { adminPracticeAreaRoutes } from './admin/practice-area.routes.js';
import { adminInsightRoutes } from './admin/insight.routes.js';
import { adminTopicRoutes } from './admin/topic.routes.js';
import { adminCustomPageRoutes } from './admin/custom-page.routes.js';
import { adminBookingRoutes } from './admin/booking.routes.js';
import { adminStoryRoutes } from './admin/story.routes.js';
import { adminPrivacyRoutes } from './admin/privacy.routes.js';

/**
 * The one place routers are mounted.
 *
 * `/api/v1` is part of the documented path in openapi.yaml (ADR-019), so the
 * URLs here match the spec and the mock exactly.
 */
export const API_PREFIX = '/api/v1';

export const apiRoutes: Router = Router();

apiRoutes.use(healthRoutes);
apiRoutes.use(siteRoutes);
apiRoutes.use(contentRoutes);
apiRoutes.use(personRoutes);
apiRoutes.use(insightRoutes);
apiRoutes.use(pageRoutes);
apiRoutes.use(recognitionRoutes);
apiRoutes.use(legalPageRoutes);
apiRoutes.use(searchRoutes);
apiRoutes.use(redirectRoutes);
apiRoutes.use(customPageRoutes);
apiRoutes.use(storyRoutes);

// Admin routers deny by default: each states its own auth and roles.
apiRoutes.use(submissionRoutes);
apiRoutes.use(newsletterRoutes);
apiRoutes.use(bookingRoutes);

// Only the local private driver hands out links this API has to redeem; with
// S3 the presigned URL points at S3, so the route does not exist at all.
if (config.STORAGE_PRIVATE_DRIVER === 'local') {
  apiRoutes.use(fileRoutes);
}

apiRoutes.use('/admin', adminAuthRoutes);
apiRoutes.use('/admin', adminUserRoutes);
apiRoutes.use('/admin', adminRoleRoutes);
apiRoutes.use('/admin', adminContentRoutes);
apiRoutes.use('/admin', adminSingletonRoutes);
apiRoutes.use('/admin', adminMediaRoutes);
apiRoutes.use('/admin', adminSubmissionRoutes);
apiRoutes.use('/admin', adminNewsletterRoutes);
apiRoutes.use('/admin', adminVersionRoutes);
apiRoutes.use('/admin', adminTrashRoutes);
apiRoutes.use('/admin', adminNotificationRoutes);
apiRoutes.use('/admin', adminSearchRoutes);
apiRoutes.use('/admin', adminRedirectRoutes);
apiRoutes.use('/admin', adminPeopleRoutes);
apiRoutes.use('/admin', adminLegalRoutes);
apiRoutes.use('/admin', adminPracticeAreaRoutes);
apiRoutes.use('/admin', adminInsightRoutes);
apiRoutes.use('/admin', adminTopicRoutes);
apiRoutes.use('/admin', adminCustomPageRoutes);
apiRoutes.use('/admin', adminBookingRoutes);
apiRoutes.use('/admin', adminStoryRoutes);
apiRoutes.use('/admin', adminPrivacyRoutes);
