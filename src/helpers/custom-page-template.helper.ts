/**
 * The custom-page templates (ADR-103). A create that gives no sections starts
 * from its template's: blank has none; landing is the design's event page
 * (hero, event details, agenda, speakers, call to action); legal is one text
 * section. Placeholders are for the editor to replace before publishing.
 */

const PENDING = '[PENDING FROM FIRM]';

const shown = { hidden: false, after: null } as const;

function templateSections(template: unknown, name: string): Record<string, unknown>[] {
  if (template === 'landing') {
    return [
      {
        type: 'hero',
        ...shown,
        title: name,
        text: null,
        image: null,
        primaryButton: null,
        secondaryButton: null,
      },
      {
        type: 'eventDetails',
        ...shown,
        startsAt: null,
        endsAt: null,
        venue: null,
        dressCode: null,
        button: null,
      },
      { type: 'agenda', ...shown, heading: 'Agenda', items: [] },
      { type: 'speakers', ...shown, heading: 'Speakers', speakers: [] },
      { type: 'cta', ...shown, title: PENDING, text: null, button: null },
    ];
  }
  if (template === 'legal') {
    return [{ type: 'text', ...shown, heading: null, body: `<p>${PENDING}</p>` }];
  }
  return [];
}

export function applyCustomPageTemplate(input: Record<string, unknown>): Record<string, unknown> {
  if (input.sections !== undefined) return input;
  const name = typeof input.name === 'string' ? input.name : PENDING;
  return { ...input, sections: templateSections(input.template, name) };
}
