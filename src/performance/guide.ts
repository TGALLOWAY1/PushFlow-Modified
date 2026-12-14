import { drumRackNoteAt } from '../engine/surface/drumRackPads';
import { ALL_PADS } from '../engine/surface/padGrid';
import type { Page, Plan } from './types';
import { midiNoteToName } from '../utils/midiNotes';
import { settingsAt } from './project';

export const colors = {
  drums: '#ff924a',
  cymbals: '#ffccab',
  bass: '#bd94ff',
  melodic: '#74e1ad',
  backing: '#78b6ff',
  fx: '#ffdc65',
  controls: '#ffffff',
  empty: '#292b31',
};
export const padNotes = [...ALL_PADS]
  .sort((a, b) => b.row - a.row || a.col - b.col)
  .map(({ row, col }) => drumRackNoteAt(row, col));

function escape(value: string) {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

export function guide(plan: Plan, page: Page) {
  const { song } = plan.project;
  const { settings } = settingsAt(plan.project, page.start);
  const label = `${song.title}   /   ${page.name}   ·   ${page.bank}`;
  const cells = padNotes
    .map((note, i) => {
      const p = page.pads.find((p) => p.note === note);
      const pos = `transform="translate(${24 + (i % 8) * 100} ${112 + Math.floor(i / 8) * 76})"`;
      if (!p) return `<rect ${pos} width="94" height="70" rx="7" fill="${colors.empty}"/>`;
      const name = p.name.length > 9 ? p.name.slice(0, 8) + '…' : p.name;
      return `<g ${pos} data-note="${note}" data-key="${escape(p.key)}" data-finger="${p.finger}">
      <title>${escape(p.name)} · ${escape(p.voice)} · ${p.role} · ${note} ${midiNoteToName(note)}</title>
      <rect width="94" height="70" rx="7" fill="${colors[p.family]}"/>
      <text x="8" y="18" font-size="14" font-weight="bold">${p.finger}</text>
      <text x="86" y="18" text-anchor="end" font-size="14">${note}</text>
      <text x="47" y="42" text-anchor="middle" font-weight="bold" font-size="${name.length > 7 ? 14 : 17}">${escape(name)}</text>
      <text x="47" y="61" text-anchor="middle" font-size="13">${p.role === 'instrument' ? 'Key ' + p.pitch : p.role === 'phrase' ? 'Phrase' : 'Pad'}</text>
    </g>`;
    })
    .join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="842" height="804" viewBox="0 0 842 804" font-family="Arial, sans-serif">
    <rect width="842" height="804" fill="#15161a"/>
    <text x="24" y="30" fill="#b8c3ff" letter-spacing="2" font-size="14" font-weight="bold">PUSHFLOW   /   PUSH 3</text>
    <text x="818" y="30" text-anchor="end" fill="#d4d6e0" font-size="15">${plan.version}</text>
    <text x="24" y="65" fill="white" font-weight="bold" font-size="29">${escape(label.slice(0, 48))}</text>
    <text x="24" y="92" fill="#c9cddd" font-size="18">${settings.preset}   ·   ${song.bpm} BPM   ·   ${escape(song.key)}   ·   Bars ${page.start + 1}–${page.end}   ·   ${page.pads.length} active pads</text>
    <g fill="#14151a">${cells}</g>
    <text x="24" y="747" font-size="16" fill="#e1e3eb">L / R hand   ·   1 thumb   2 index   3 middle   4 ring   5 little   ·   MIDI 36 = C1</text>
    ${Object.entries(colors)
      .slice(0, 6)
      .map(
        ([key, color], i) =>
          `<rect x="${24 + i * 133}" y="768" width="13" height="13" rx="3" fill="${color}"/><text x="${44 + i * 133}" y="780" fill="#e1e3eb" font-size="16">${key}</text>`,
      )
      .join('')}
  </svg>`;
}
