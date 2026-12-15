import { type FingerType } from '../../../types/fingerModel';
import { FINGER_NUMBER, fingerOnlyName, handColor, handName } from '../../../utils/fingerNotation';

// Left hand viewed from above. Mirror the silhouette and positions, never the numbers.
const tips: [FingerType, number, number][] = [
  ['thumb', 118, 89], ['index', 85, 28], ['middle', 59, 13],
  ['ring', 33, 24], ['pinky', 11, 49],
];

export function FingerGuide() {
  return (
    <figure className="finger-guide">
      <figcaption className="section-header">Finger guide</figcaption>
      <svg viewBox="0 0 302 186" role="img" aria-label="L for left hand, R for right hand. Both hands count from the thumb outwards.">
        {(['left', 'right'] as const).map(hand => (
          <g key={hand} style={{ color: handColor(hand) ?? undefined }} transform={hand === 'left' ? 'translate(5 4)' : 'translate(159 4)'}>
            <path
              transform={hand === 'right' ? 'translate(138 0) scale(-1 1)' : undefined}
              d="M24 144 Q8 125 6 101 L1 52 C0 36 19 34 21 49 L26 82 L23 26 C22 10 43 9 44 25 L48 75 L48 14 C48 -2 70 -2 70 14 L70 75 L74 28 C75 12 97 13 96 29 L92 98 Q92 105 98 98 L110 82 C120 69 136 81 127 95 L106 130 Q99 141 90 148"
              fill="currentColor" fillOpacity=".12" stroke="currentColor" strokeOpacity=".65" strokeWidth="1.6" strokeLinecap="round"
            />
            {tips.map(([finger, x, y]) => (
              <text key={finger} x={hand === 'left' ? x : 138 - x} y={y + 5} fill="currentColor" fontSize="15">
                {FINGER_NUMBER[finger]}
              </text>
            ))}
            <text x={hand === 'left' ? 57 : 81} y="116" fontSize="24" fill="currentColor">{hand === 'left' ? 'L' : 'R'}</text>
            <text x={hand === 'left' ? 57 : 81} y="171" fill="currentColor" fontSize="14">{handName(hand)}</text>
          </g>
        ))}
      </svg>
      <div className="flex flex-wrap justify-center gap-x-3 gap-y-1 text-pf-xs text-text-secondary">
        {tips.map(([finger]) => (
          <span key={finger}><b>{FINGER_NUMBER[finger]}</b> {fingerOnlyName(finger)}</span>
        ))}
      </div>
    </figure>
  );
}
