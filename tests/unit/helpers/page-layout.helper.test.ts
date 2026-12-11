import { describe, expect, it } from 'vitest';
import { PAGE_SECTIONS, NON_SECTION_FIELDS } from '../../../src/constants/page-sections.js';
import { PAGE_SCHEMAS } from '../../../src/validators/pages/index.js';
import { PAGE_KEYS } from '../../../src/constants/enums.js';
import {
  defaultLayout,
  resolveLayout,
  visibleSections,
} from '../../../src/helpers/page-layout.helper.js';

describe('page sections (ADR-078)', () => {
  it.each(PAGE_KEYS.values)('lists exactly the sections the %s schema stores', (key) => {
    const shape = (PAGE_SCHEMAS[key] as unknown as { shape: Record<string, unknown> }).shape;
    const stored = Object.keys(shape).filter((field) => !NON_SECTION_FIELDS.includes(field));

    expect([...PAGE_SECTIONS[key]].sort()).toEqual(stored.sort());
  });
});

describe('resolveLayout', () => {
  it('defaults to every section in order, all shown, when none is stored', () => {
    expect(resolveLayout('people', undefined)).toEqual([
      { section: 'hero', hidden: false },
      { section: 'directorySection', hidden: false },
      { section: 'faqs', hidden: false },
      { section: 'closingBanner', hidden: false },
    ]);
    expect(resolveLayout('people', [])).toEqual(defaultLayout('people'));
    expect(resolveLayout('faq', undefined).map((item) => item.section)).toEqual([
      'hero',
      'closingBanner',
    ]);
  });

  it('drops unknown and repeated sections, and appends missing ones shown', () => {
    const stored = [
      { section: 'directorySection', hidden: true },
      { section: 'gone', hidden: false },
      { section: 'directorySection', hidden: false },
    ];

    expect(resolveLayout('people', stored)).toEqual([
      { section: 'directorySection', hidden: true },
      { section: 'hero', hidden: false },
      { section: 'faqs', hidden: false },
      { section: 'closingBanner', hidden: false },
    ]);
  });
});

describe('visibleSections', () => {
  it('lists the shown sections in their order', () => {
    const stored = [
      { section: 'directorySection', hidden: false },
      { section: 'hero', hidden: true },
    ];

    expect(visibleSections('people', stored)).toEqual([
      'directorySection',
      'faqs',
      'closingBanner',
    ]);
  });
});
