import chroma from 'chroma-js';
import { expect, test } from 'vitest';
import { padInk } from '../../../src/ui/components/padInk';
import { SOUND_PALETTE } from '../../../src/utils/soundPalette';

test('small pad labels meet 4.5:1 on every default sound and custom mid-tones', () => {
  for (const fill of [...SOUND_PALETTE, '#000000', '#777777', '#ffffff']) {
    expect(chroma.contrast(fill, padInk(fill)), fill).toBeGreaterThanOrEqual(4.5);
  }
});

test('an unknown project colour falls back to the normal panel text', () => {
  expect(padInk('unknown')).toBe('var(--text-primary)');
});
