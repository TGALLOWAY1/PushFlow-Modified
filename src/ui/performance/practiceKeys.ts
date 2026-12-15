import type { Pad } from '../../performance/types';

// Start with the home row for each finger. Additional pads under a finger
// use the same column whenever possible. These are local QWERTY shortcuts.
const columns: Record<string, string> = {
  L1: 'VBG',
  L2: 'FR4T5',
  L3: 'DE3C',
  L4: 'SW2X',
  L5: 'AQ1Z',
  R1: 'NMH',
  R2: 'JU7Y6',
  R3: 'KI8',
  R4: 'LO9',
  R5: 'P0',
};

export function practiceKeys(pads: Pad[], route?: string) {
  const live = pads.filter((p) =>
    route ? p.role === 'instrument' && p.voice === route : p.role !== 'instrument',
  );
  const keys = new Map<number, string>();
  const available = new Set(Object.values(columns).join(''));
  for (const p of live) {
    const k = [...(columns[p.finger] ?? '')].find((k) => available.has(k));
    if (k) {
      keys.set(p.note, k);
      available.delete(k);
    }
  }
  for (const p of live) {
    if (keys.has(p.note)) continue;
    const k = available.values().next().value;
    if (!k) break;
    keys.set(p.note, k);
    available.delete(k);
  }
  return keys;
}
