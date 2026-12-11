import { z } from 'zod';
import type { ZodTypeAny } from 'zod';
import { layoutSections } from '../../constants/page-sections.js';
import type { PageKey } from '../../types/api.js';

/**
 * A page's `layout` (ADR-078): exactly the key's cards (ADR-136), each once, in the
 * order they show, each shown or hidden. Optional on a write: a page without
 * one keeps the layout it has (or the default).
 */
export function layoutSchema(key: PageKey): ZodTypeAny {
  const sections = layoutSections(key);

  return z
    .array(
      z
        .object({
          section: z.string().refine((value) => sections.includes(value), {
            message: `must be one of: ${sections.join(', ')}`,
          }),
          hidden: z.boolean(),
        })
        .strict()
    )
    .superRefine((items, ctx) => {
      const listed = items.map((item) => item.section);
      const repeated = listed.filter((section, index) => listed.indexOf(section) !== index);
      const missing = sections.filter((section) => !listed.includes(section));

      if (repeated.length > 0) {
        ctx.addIssue({ code: 'custom', message: `listed more than once: ${repeated.join(', ')}` });
      }
      if (missing.length > 0) {
        ctx.addIssue({ code: 'custom', message: `missing sections: ${missing.join(', ')}` });
      }
    });
}
