import type { Request, Response } from 'express';
import type { Types } from 'mongoose';
import { UnauthenticatedError } from '../../core/errors.js';
import {
  addTimeOff,
  createBookingLawyer,
  getBookingSettings,
  listBookingLawyers,
  replaceBookingLawyer,
  replaceBookingSettings,
} from '../../services/booking-setup.service.js';
import {
  toBookingLawyerAdmin,
  toBookingRef,
  toBookingSettings,
} from '../../serializers/booking.serializer.js';
import { readBody, readParams } from '../../middlewares/validate.middleware.js';
import { idParams } from '../../validators/common.validator.js';
import {
  bookingLawyerCreate,
  bookingLawyerWrite,
  bookingSettingsBody,
  timeOffWrite,
} from '../../validators/booking.validator.js';

/** Booking settings, lawyers' hours and time off (K6–K9; ADR-111). */

const actorContext = (req: Request): { actorId: Types.ObjectId } => {
  if (!req.user) throw new UnauthenticatedError();
  return { actorId: req.user.id };
};

export async function getBookingSettingsHandler(_req: Request, res: Response): Promise<void> {
  res.json({ data: toBookingSettings(await getBookingSettings()) });
}

export async function replaceBookingSettingsHandler(req: Request, res: Response): Promise<void> {
  const body = readBody(req, bookingSettingsBody);

  res.json({ data: toBookingSettings(await replaceBookingSettings(body, actorContext(req))) });
}

export async function listBookingLawyersHandler(_req: Request, res: Response): Promise<void> {
  res.json({ data: (await listBookingLawyers()).map(toBookingLawyerAdmin) });
}

export async function createBookingLawyerHandler(req: Request, res: Response): Promise<void> {
  const lawyer = await createBookingLawyer(readBody(req, bookingLawyerCreate), actorContext(req));

  res.status(201).json({ data: toBookingLawyerAdmin(lawyer) });
}

export async function replaceBookingLawyerHandler(req: Request, res: Response): Promise<void> {
  const { id } = readParams(req, idParams);
  const lawyer = await replaceBookingLawyer(
    id,
    readBody(req, bookingLawyerWrite),
    actorContext(req)
  );

  res.json({ data: toBookingLawyerAdmin(lawyer) });
}

export async function addTimeOffHandler(req: Request, res: Response): Promise<void> {
  const { id } = readParams(req, idParams);
  const { lawyer, affected } = await addTimeOff(id, readBody(req, timeOffWrite), actorContext(req));

  res.status(201).json({
    data: toBookingLawyerAdmin(lawyer),
    meta: { affected: affected.map(toBookingRef) },
  });
}
