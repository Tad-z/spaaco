import { Router } from 'express';
import {
  getApplicationCvHandler,
  getApplicationHandler,
  getEnquiryHandler,
  getMessageHandler,
  listApplicationsHandler,
  listEnquiriesHandler,
  listMessagesHandler,
  updateApplicationHandler,
  updateEnquiryHandler,
  updateMessageHandler,
  replyToMessageHandler,
  forwardMessageHandler,
} from '../../controllers/admin/submission.controller.js';
import { requireAuth } from '../../middlewares/require-auth.middleware.js';
import { requirePermission } from '../../middlewares/require-permission.middleware.js';
import { validate } from '../../middlewares/validate.middleware.js';
import { noStore } from '../../middlewares/cache-headers.middleware.js';
import { idParams } from '../../validators/common.validator.js';
import {
  applicationPatch,
  listApplicationsQuery,
  listSubmissionsQuery,
  submissionPatch,
} from '../../validators/submission.validator.js';
import {
  listMessagesQuery,
  messageForwardBody,
  messagePatch,
  messageReplyBody,
} from '../../validators/message.validator.js';

/**
 * Submissions, split by who the firm says should handle them.
 *
 * `bookings_messages` covers enquiries and messages; `careers` covers
 * applications and CVs (ADR-079). Whoever writes the website has no reason to
 * read a client's matter or a job applicant's history.
 */
export const adminSubmissionRoutes: Router = Router();

const clientFacing = [noStore, requireAuth(), requirePermission('bookings_messages')] as const;
const hiring = [noStore, requireAuth(), requirePermission('careers')] as const;

adminSubmissionRoutes.get(
  '/enquiries',
  ...clientFacing,
  validate({ query: listSubmissionsQuery }),
  listEnquiriesHandler
);

adminSubmissionRoutes.get(
  '/enquiries/:id',
  ...clientFacing,
  validate({ params: idParams }),
  getEnquiryHandler
);

adminSubmissionRoutes.patch(
  '/enquiries/:id',
  ...clientFacing,
  validate({ params: idParams, body: submissionPatch }),
  updateEnquiryHandler
);

adminSubmissionRoutes.get(
  '/messages',
  ...clientFacing,
  validate({ query: listMessagesQuery }),
  listMessagesHandler
);

adminSubmissionRoutes.get(
  '/messages/:id',
  ...clientFacing,
  validate({ params: idParams }),
  getMessageHandler
);

adminSubmissionRoutes.patch(
  '/messages/:id',
  ...clientFacing,
  validate({ params: idParams, body: messagePatch }),
  updateMessageHandler
);

// Reply by email and forward to an office (M1–M2, ADR-141).
adminSubmissionRoutes.post(
  '/messages/:id/reply',
  ...clientFacing,
  validate({ params: idParams, body: messageReplyBody }),
  replyToMessageHandler
);

adminSubmissionRoutes.post(
  '/messages/:id/forward',
  ...clientFacing,
  validate({ params: idParams, body: messageForwardBody }),
  forwardMessageHandler
);

adminSubmissionRoutes.get(
  '/applications',
  ...hiring,
  validate({ query: listApplicationsQuery }),
  listApplicationsHandler
);

adminSubmissionRoutes.get(
  '/applications/:id',
  ...hiring,
  validate({ params: idParams }),
  getApplicationHandler
);

adminSubmissionRoutes.patch(
  '/applications/:id',
  ...hiring,
  validate({ params: idParams, body: applicationPatch }),
  updateApplicationHandler
);

adminSubmissionRoutes.get(
  '/applications/:id/cv',
  ...hiring,
  validate({ params: idParams }),
  getApplicationCvHandler
);
