import { describe, expect, it } from 'vitest';
import { findClientName } from '../../../src/helpers/client-name.helper.js';

describe('findClientName', () => {
  it.each([
    ['We helped Mrs Bello, a widow, keep the family home.', 'Mrs Bello'],
    ['Advice to Chief Adeyemi Okafor on probate.', 'Chief Adeyemi Okafor'],
    ['Acting for Alhaji Musa in a tenancy dispute.', 'Alhaji Musa'],
    ['Dr. Obi asked for help.', 'Dr. Obi'],
  ])('catches %j', (text, name) => {
    expect(findClientName(text)).toBe(name);
  });

  it.each([
    'We helped a widow obtain letters of administration and keep the family home.',
    'Registration help for a community cooperative in Lagos.',
    'Mr',
    null,
  ])('passes %j', (text) => {
    expect(findClientName(text)).toBeNull();
  });
});
