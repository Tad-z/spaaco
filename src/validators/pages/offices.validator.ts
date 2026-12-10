import { z } from 'zod';
import { hero, seo } from '../common.validator.js';
import { OFFICE_LAYOUTS } from '../../constants/enums.js';

/**
 * The office cards are embedded from the offices collection; the page holds
 * how they show and which general contacts it lists (ADR-101). Both sections
 * are optional, so a page saved before them still validates.
 */
export const officesPageSchema = z
  .object({
    hero,
    officesSection: z
      .object({
        layout: z.enum(OFFICE_LAYOUTS),
        showMap: z.boolean(),
        showHours: z.boolean(),
        showPhoto: z.boolean(),
      })
      .strict()
      .nullable()
      .optional(),
    // Keys into the settings contact directory, in order.
    contactsSection: z
      .object({ contacts: z.array(z.string().trim().min(1).max(40)).max(10) })
      .strict()
      .nullable()
      .optional(),
    seo,
  })
  .strict();

export type OfficesPageInput = z.infer<typeof officesPageSchema>;
