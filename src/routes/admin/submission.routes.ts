import { Router } from 'express';
import {
  getEnquiryHandler,
  getMessageHandler,
  listEnquiriesHandler,
  listMessagesHandler,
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
import { listSubmissionsQuery, submissionPatch } from '../../validators/submission.validator.js';
import {
  listMessagesQuery,
  messageForwardBody,
  messagePatch,
  messageReplyBody,
} from '../../validators/message.validator.js';

/**
 * Enquiries and messages, for whoever handles them (`bookings_messages`,
 * ADR-079). Whoever writes the website has no reason to read a client's matter.
 * Job applications go to HR by email (ADR-151).
 */
export const adminSubmissionRoutes: Router = Router();

const clientFacing = [noStore, requireAuth(), requirePermission('bookings_messages')] as const;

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
