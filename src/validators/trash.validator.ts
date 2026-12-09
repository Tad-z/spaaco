import { z } from 'zod';
import { objectId, pagination } from './common.validator.js';

/** Trash (ADR-077). */

export const trashItemParams = z.object({ id: objectId });

export const listTrashQuery = pagination;

export const restoreTrashBody = z.object({ as: z.enum(['draft', 'live']) }).strict();

export type RestoreTrashBody = z.infer<typeof restoreTrashBody>;
