/**
 * The practice-area template (ADR-086). Every area page has the same sections,
 * so a new area needs only a name: what a create leaves out is filled in here,
 * with placeholders the editor replaces before publishing. The short label
 * follows the name, and the Home and hero texts follow the card summary.
 */

const PENDING = '[PENDING FROM FIRM]';

/** The placeholder Core Services card; the model needs at least one. */
export const TEMPLATE_CORE_SERVICES = [
  { title: '[Service title]', description: PENDING, icon: null },
] as const;

export function applyPracticeAreaTemplate(input: Record<string, unknown>): Record<string, unknown> {
  const summary = typeof input.summary === 'string' ? input.summary : PENDING;

  return {
    ...input,
    shortLabel: input.shortLabel ?? input.title,
    summary,
    homeSummary: input.homeSummary ?? summary,
    heroIntro: input.heroIntro ?? summary,
    coreServices: input.coreServices ?? TEMPLATE_CORE_SERVICES.map((service) => ({ ...service })),
  };
}
