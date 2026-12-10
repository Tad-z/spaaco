import type { Request, Response } from 'express';
import type { Types } from 'mongoose';
import { UnauthenticatedError } from '../../core/errors.js';
import {
  EXPORT_HEADER,
  addBookingNote,
  bookingCalendar,
  bookingSlots,
  changeStatus,
  exportBookings,
  freeLawyersFor,
  getBooking,
  listBookings,
  reassignBooking,
  rescheduleBooking,
} from '../../services/booking.service.js';
import {
  toBookingAdmin,
  toBookingCalendar,
  toBookingLawyerAdmin,
  toBookingSlots,
} from '../../serializers/booking.serializer.js';
import { toMeta } from '../../helpers/pagination.helper.js';
import { toCsv } from '../../helpers/csv.helper.js';
import { readBody, readParams, readQuery } from '../../middlewares/validate.middleware.js';
import { idParams } from '../../validators/common.validator.js';
import {
  adminSlotsQuery,
  calendarQuery,
  exportBookingsQuery,
  listBookingsQuery,
  noteBody,
  reassignBody,
  rescheduleBody,
  statusChangeBody,
} from '../../validators/booking.validator.js';

/** The bookings inbox and calendar (B1–B8; ADR-112). */

const actorContext = (req: Request): { actorId: Types.ObjectId } => {
  if (!req.user) throw new UnauthenticatedError();
  return { actorId: req.user.id };
};

export async function listBookingsHandler(req: Request, res: Response): Promise<void> {
  const query = readQuery(req, listBookingsQuery);
  const { items, total, newCount } = await listBookings(query, actorContext(req));

  res.json({
    data: items.map(toBookingAdmin),
    meta: { ...toMeta(query.page, query.pageSize, total), newCount },
  });
}

export async function exportBookingsHandler(req: Request, res: Response): Promise<void> {
  const rows = await exportBookings(readQuery(req, exportBookingsQuery), actorContext(req));
  const date = new Date().toISOString().slice(0, 10);

  res
    .type('text/csv; charset=utf-8')
    .attachment(`bookings-${date}.csv`)
    .send(toCsv(EXPORT_HEADER, rows));
}

export async function bookingCalendarHandler(req: Request, res: Response): Promise<void> {
  const calendar = await bookingCalendar(readQuery(req, calendarQuery), actorContext(req));

  res.json({ data: toBookingCalendar(calendar) });
}

export async function getBookingHandler(req: Request, res: Response): Promise<void> {
  const { id } = readParams(req, idParams);

  res.json({ data: toBookingAdmin(await getBooking(id, actorContext(req))) });
}

export async function changeBookingStatusHandler(req: Request, res: Response): Promise<void> {
  const { id } = readParams(req, idParams);
  const booking = await changeStatus(id, readBody(req, statusChangeBody), actorContext(req));

  res.json({ data: toBookingAdmin(booking) });
}

export async function rescheduleBookingHandler(req: Request, res: Response): Promise<void> {
  const { id } = readParams(req, idParams);
  const booking = await rescheduleBooking(id, readBody(req, rescheduleBody), actorContext(req));

  res.json({ data: toBookingAdmin(booking) });
}

export async function reassignBookingHandler(req: Request, res: Response): Promise<void> {
  const { id } = readParams(req, idParams);
  const booking = await reassignBooking(id, readBody(req, reassignBody), actorContext(req));

  res.json({ data: toBookingAdmin(booking) });
}

export async function bookingSlotsHandler(req: Request, res: Response): Promise<void> {
  const { id } = readParams(req, idParams);
  const result = await bookingSlots(id, readQuery(req, adminSlotsQuery));

  res.json({ data: toBookingSlots(result.lawyer, result) });
}

export async function freeLawyersHandler(req: Request, res: Response): Promise<void> {
  const { id } = readParams(req, idParams);

  res.json({ data: (await freeLawyersFor(id)).map(toBookingLawyerAdmin) });
}

export async function addBookingNoteHandler(req: Request, res: Response): Promise<void> {
  const { id } = readParams(req, idParams);
  const booking = await addBookingNote(id, readBody(req, noteBody), actorContext(req));

  res.status(201).json({ data: toBookingAdmin(booking) });
}
