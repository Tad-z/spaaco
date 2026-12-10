/**
 * Fill `{name}` placeholders in an editable email (ADR-113). An unknown
 * placeholder is left as written, so a typo shows in the preview rather than
 * vanishing.
 */
export const fillPlaceholders = (template: string, values: Record<string, string>): string =>
  template.replace(/\{(\w+)\}/g, (whole, key: string) => values[key] ?? whole);
