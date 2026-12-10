import { Router } from 'express';
import {
  addTimeOffHandler,
  createBookingLawyerHandler,
  getBookingSettingsHandler,
  listBookingLawyersHandler,
  replaceBookingLawyerHandler,
  replaceBookingSettingsHandler,
} from '../../controllers/admin/booking-setup.controller.js';
import {
  addBookingNoteHandler,
  bookingCalendarHandler,
  bookingSlotsHandler,
  changeBookingStatusHandler,
  exportBookingsHandler,
  freeLawyersHandler,
  getBookingHandler,
  listBookingsHandler,
  reassignBookingHandler,
  rescheduleBookingHandler,
} from '../../controllers/admin/booking.controller.js';
import { requireAuth } from '../../middlewares/require-auth.middleware.js';
import { requirePermission } from '../../middlewares/require-permission.middleware.js';
import { validate } from '../../middlewares/validate.middleware.js';
import { noStore } from '../../middlewares/cache-headers.middleware.js';
import { idParams } from '../../validators/common.validator.js';
import {
  adminSlotsQuery,
  bookingLawyerCreate,
  bookingLawyerWrite,
  bookingSettingsBody,
  calendarQuery,
  exportBookingsQuery,
  listBookingsQuery,
  noteBody,
  reassignBody,
  rescheduleBody,
  statusChangeBody,
  timeOffWrite,
} from '../../validators/booking.validator.js';

/**
 * Bookings under `/admin/bookings` (ADR-111 to ADR-113). Everything needs
 * `bookings_messages`, the Intake permission (ADR-079). The fixed paths are
 * registered before `/bookings/:id`.
 */
export const adminBookingRoutes: Router = Router();

const guarded = [noStore, requireAuth(), requirePermission('bookings_messages')] as const;

adminBookingRoutes.get('/booking-settings', ...guarded, getBookingSettingsHandler);

adminBookingRoutes.put(
  '/booking-settings',
  ...guarded,
  validate({ body: bookingSettingsBody }),
  replaceBookingSettingsHandler
);

adminBookingRoutes.get('/booking-lawyers', ...guarded, listBookingLawyersHandler);

adminBookingRoutes.post(
  '/booking-lawyers',
  ...guarded,
  validate({ body: bookingLawyerCreate }),
  createBookingLawyerHandler
);

adminBookingRoutes.put(
  '/booking-lawyers/:id',
  ...guarded,
  validate({ params: idParams, body: bookingLawyerWrite }),
  replaceBookingLawyerHandler
);

adminBookingRoutes.post(
  '/booking-lawyers/:id/time-off',
  ...guarded,
  validate({ params: idParams, body: timeOffWrite }),
  addTimeOffHandler
);

adminBookingRoutes.get(
  '/bookings',
  ...guarded,
  validate({ query: listBookingsQuery }),
  listBookingsHandler
);

adminBookingRoutes.get(
  '/bookings/export',
  ...guarded,
  validate({ query: exportBookingsQuery }),
  exportBookingsHandler
);

adminBookingRoutes.get(
  '/bookings/calendar',
  ...guarded,
  validate({ query: calendarQuery }),
  bookingCalendarHandler
);

adminBookingRoutes.get(
  '/bookings/:id',
  ...guarded,
  validate({ params: idParams }),
  getBookingHandler
);

adminBookingRoutes.post(
  '/bookings/:id/status',
  ...guarded,
  validate({ params: idParams, body: statusChangeBody }),
  changeBookingStatusHandler
);

adminBookingRoutes.post(
  '/bookings/:id/reschedule',
  ...guarded,
  validate({ params: idParams, body: rescheduleBody }),
  rescheduleBookingHandler
);

adminBookingRoutes.post(
  '/bookings/:id/reassign',
  ...guarded,
  validate({ params: idParams, body: reassignBody }),
  reassignBookingHandler
);

adminBookingRoutes.get(
  '/bookings/:id/slots',
  ...guarded,
  validate({ params: idParams, query: adminSlotsQuery }),
  bookingSlotsHandler
);

adminBookingRoutes.get(
  '/bookings/:id/lawyers',
  ...guarded,
  validate({ params: idParams }),
  freeLawyersHandler
);

adminBookingRoutes.post(
  '/bookings/:id/notes',
  ...guarded,
  validate({ params: idParams, body: noteBody }),
  addBookingNoteHandler
);
