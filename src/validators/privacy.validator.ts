import { z } from 'zod';
import { PAGINATION } from '../config/constants.js';

/** Site settings' Privacy and data (T5, ADR-144). */

export const privacyRetentionBody = z
  .object({
    bookingsNotEngagedDays: z.number().int().min(30).max(3650),
    messagesDays: z.number().int().min(30).max(3650),
  })
  .strict();

/** An email address, or a phone number with at least 7 digits. */
export const privacyQueryBody = z
  .object({
    query: z
      .string()
      .trim()
      .min(3)
      .max(254)
      .refine(
        (value) =>
          value.includes('@')
            ? z.string().email().safeParse(value).success
            : value.replace(/\D/g, '').length >= 7,
        'give an email address or a phone number'
      ),
  })
  .strict();

export const listPrivacyRequestsQuery = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    pageSize: z.coerce.number().int().min(1).max(PAGINATION.maxPageSize).default(20),
  })
  .strict();

export type PrivacyRetentionBody = z.infer<typeof privacyRetentionBody>;
export type PrivacyQueryBody = z.infer<typeof privacyQueryBody>;
export type ListPrivacyRequestsQuery = z.infer<typeof listPrivacyRequestsQuery>;
