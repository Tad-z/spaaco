import type { BookingStatus } from '../types/api.js';

/**
 * The booking pipeline (ADR-112): new → confirmed → met → engaged or
 * declined, with cancelled and on hold (a possible conflict) to the side.
 * "Reopen" is a move back to new (or to met, after a meeting).
 */
const NEXT: Record<BookingStatus, readonly BookingStatus[]> = {
  new: ['confirmed', 'on_hold', 'declined', 'cancelled'],
  on_hold: ['new', 'confirmed', 'declined', 'cancelled'],
  confirmed: ['met', 'on_hold', 'declined', 'cancelled'],
  met: ['engaged', 'declined'],
  engaged: [],
  declined: ['new', 'met'],
  cancelled: ['new'],
};

export const canMoveTo = (from: BookingStatus, to: BookingStatus): boolean =>
  NEXT[from].includes(to);

/**
 * Whether a booking in this status keeps the lawyer's time. Declined and
 * cancelled ones free it, so the slot is offered again.
 */
export const holdsSlot = (status: BookingStatus): boolean =>
  status !== 'declined' && status !== 'cancelled';
