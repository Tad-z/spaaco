import { z } from 'zod';
import { pagination } from './common.validator.js';
import { pageKeyParams } from './page.validator.js';
import { legalKeyParams } from './legal-page.validator.js';
import { adminItemParams } from './content.validator.js';

/** Version history (ADR-076). */

const number = z.coerce.number().int().min(1);

export const versionNumberParams = z.object({ number });
export const pageVersionParams = pageKeyParams.extend({ number });
export const legalVersionParams = legalKeyParams.extend({ number });
export const contentVersionParams = adminItemParams.extend({ number });

export const listVersionsQuery = pagination;

export type ListVersionsQuery = z.infer<typeof listVersionsQuery>;
