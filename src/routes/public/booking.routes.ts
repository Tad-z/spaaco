import { Router } from 'express';
import {
  createBookingHandler,
  listBookableLawyersHandler,
  listBookingSlotsHandler,
} from '../../controllers/public/booking.controller.js';
import { validate } from '../../middlewares/validate.middleware.js';
import { noStore } from '../../middlewares/cache-headers.middleware.js';
import { bookingLimiter } from '../../middlewares/rate-limit.middleware.js';
import { bookingBody, slotsQuery } from '../../validators/booking.validator.js';

/**
 * Discuss a Mandate as a booking (ADR-111, ADR-112). Never cached: a slot
 * taken a moment ago must not be offered from a cache. The public read
 * limiter on `/api/v1` covers the reads.
 */
export const bookingRoutes: Router = Router();

bookingRoutes.get('/bookings/lawyers', noStore, listBookableLawyersHandler);

bookingRoutes.get(
  '/bookings/slots',
  noStore,
  validate({ query: slotsQuery }),
  listBookingSlotsHandler
);

// Rate limited and captcha protected like the enquiry form it extends.
bookingRoutes.post(
  '/bookings',
  noStore,
  bookingLimiter,
  validate({ body: bookingBody }),
  createBookingHandler
);
