import type { Request, Response } from 'express';
import { listPublicLawyers, publicSlots } from '../../services/booking-slot.service.js';
import { toBookableLawyer, toBookingSlots } from '../../serializers/booking.serializer.js';
import { submitBooking } from '../../services/booking.service.js';
import { readBody, readQuery } from '../../middlewares/validate.middleware.js';
import { bookingBody, slotsQuery } from '../../validators/booking.validator.js';

/** Discuss a Mandate's Select Staff and Book Time steps (ADR-111). */

export async function listBookableLawyersHandler(_req: Request, res: Response): Promise<void> {
  res.json({ data: (await listPublicLawyers()).map(toBookableLawyer) });
}

export async function listBookingSlotsHandler(req: Request, res: Response): Promise<void> {
  const { lawyer, from, to } = readQuery(req, slotsQuery);

  res.json({ data: toBookingSlots(lawyer, await publicSlots(lawyer, { from, to })) });
}

/** The booking itself: only a reference and the firm's message come back. */
export async function createBookingHandler(req: Request, res: Response): Promise<void> {
  const result = await submitBooking(readBody(req, bookingBody), {
    // Hashed by the service, never stored raw.
    ip: req.ip ?? '0.0.0.0',
    userAgent: req.get('user-agent'),
  });

  res.status(201).json({ data: result });
}
