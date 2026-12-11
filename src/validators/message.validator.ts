import { z } from 'zod';
import { objectId } from './common.validator.js';
import { MESSAGE_STATUSES } from '../constants/enums.js';
import { PAGINATION } from '../config/constants.js';

/** The admin side of "Message the firm" (M1–M2, ADR-141). */

export const listMessagesQuery = z
  .object({
    status: z.enum(MESSAGE_STATUSES.values).optional(),
    q: z.string().trim().min(1).max(200).optional(),
    page: z.coerce.number().int().min(1).default(1),
    pageSize: z.coerce.number().int().min(1).max(PAGINATION.maxPageSize).default(20),
  })
  .strict();

export const messagePatch = z
  .object({
    status: z.enum(MESSAGE_STATUSES.values).optional(),
    assignedTo: objectId.nullable().optional(),
  })
  .strict()
  .refine((value) => Object.keys(value).length > 0, {
    message: 'at least one field is required',
  });

export const messageReplyBody = z.object({ text: z.string().trim().min(1).max(10000) }).strict();

export const messageForwardBody = z
  .object({
    office: objectId,
    note: z.string().trim().min(1).max(2000).optional(),
    tellSender: z.boolean().default(false),
  })
  .strict();

export type ListMessagesQuery = z.infer<typeof listMessagesQuery>;
export type MessagePatchBody = z.infer<typeof messagePatch>;
export type MessageReplyBody = z.infer<typeof messageReplyBody>;
export type MessageForwardBody = z.infer<typeof messageForwardBody>;
