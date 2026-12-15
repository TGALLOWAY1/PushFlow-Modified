import chroma from 'chroma-js';

/** Use the studio's dark ink where possible. Mid-tones can need pure black. */
export function padInk(color: string): string {
  if (!chroma.valid(color)) return 'var(--text-primary)';
  if (chroma.contrast(color, '#141318') >= 4.5) return '#141318';
  return chroma.contrast(color, '#fff') >= 4.5 ? '#fff' : '#000';
}
