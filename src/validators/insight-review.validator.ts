import { z } from 'zod';
import { objectId } from './common.validator.js';

/** The review workflow (ADR-093). */

export const submitBody = z
  .object({ reviewer: objectId, note: z.string().trim().max(1000).nullable().optional() })
  .strict();

export const commentBody = z
  .object({
    quote: z.string().trim().min(1).max(2000),
    body: z.string().trim().min(1).max(2000),
  })
  .strict();

export const commentParams = z.object({ id: objectId, commentId: objectId });

export const resolveCommentBody = z.object({ resolved: z.boolean() }).strict();

export const sendBackBody = z.object({ message: z.string().trim().min(1).max(2000) }).strict();

export const approveBody = z
  .object({
    at: z.string().datetime({ offset: true }).nullable().optional(),
    note: z.string().trim().max(200).nullable().optional(),
    notifyAuthor: z.boolean().default(true),
  })
  .strict()
  .default({});
