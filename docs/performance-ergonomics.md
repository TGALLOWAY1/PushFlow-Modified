# How the performance gallery places a section

The planner chooses roles and slices before calling [place](../src/performance/placement.ts). Compare manual strike counts across presets to see the effect of planning. Compare the two layouts **within a section and preset** to see the effect of placement. Both layouts use exactly the same actions, holds, explicit pad edits, locks, tempo map and incoming state from the previous optimized section. Summed baseline measurements therefore describe a series of local comparisons. They do not simulate playing through a second independent sequence of banks.

## What the numbers mean

- **Travel** is the sum of Euclidean distances in pad widths between consecutive strike centroids for each hand. A centroid averages the row and column of the pads newly struck in a moment. Sustains still constrain the grip. A section includes the incoming transition if that hand played in the immediately preceding bank. Long rests count toward distance but ease speed demands.
- **Active** counts unique manual destinations, including instrument keys. A hit, a replayable clip and a pitched key have distinct identities. Multiple clip occurrences on the same key use the arrangement clock. One-shot and clip tails do not occupy fingers. Instrument and sustained patch actions occupy their finger until the scheduled release.
- **Relocations** count shared keys whose physical note changed since the preceding bank. **Anchor relocations** count the subset for kick and snare. A separate roll clip on a voice that also has single hits is excluded from anchor preference. A key that disappears and later returns is outside the consecutive-bank count.
- **Difficult transitions** record the tick, gap in milliseconds, pad notes and reason. The gap uses release to attack for a finger and onset to onset for a hand. For a chord, the displayed hand transition endpoints identify one pad of each grip. The speed calculation uses the two centroids.
- **Conflicts** identify infeasible demands in this model. A marked assignment needs revision before rehearsal. The search prefers fewer conflicts before comparing costs. A timeline can have both finger and hand diagnostics for a transition.

## Placement and assumptions

The adapter converts keyed actions to PushFlow performance events with stable identities. Temporary numbers for feature extraction are independent of imported pitch. The physical grid uses the engine’s `drumRackNoteAt` to map four 4×4 blocks. The bottom corners play 36 (C1) and 71, and the top corners play 64 and 99. MIDI 60 is C3. L/R identifies the hand. Fingers 1 through 5 are thumb, index, middle, ring and little finger.

The deterministic baseline uses PushFlow sound features, its Natural Pose seed and greedy finger solver. The seed is mirrored into the preferred half for each family, resolving collisions by nearest free pad on that side first. The solver checks grips including held keys. Drums and cymbals favor the left hand. Bass, melodic and FX gestures favor the right. The alternative seeds reuse previous placements, prefer kick on 51 and snare on 50, and try compact rows in importance order. The best candidate is refined with up to two passes of moves to neutral finger positions, adjacent moves, swaps and finger changes. Ties keep the incumbent. The engine seed context uses seed 0 and layout IDs are discarded.

PushFlow groups attacks within 25 ms of the first attack in a moment. It checks simultaneous and held keys using the engine's strict finger span, order and rotation tests. Two active pads cannot use the same finger. Left fingers may use columns 0–4, right 3–7. Simultaneous left pads must be strictly left of right pads. Finger or hand speed over 80 pads/s is a conflict. Onset gaps below 120 ms on a repeated finger, release gaps below 45 ms, and speeds over 24 pads/s up to the ceiling are difficult. A quick re-strike of a still-releasing pad across bank changes is checked even after changing fingers.

## Cost

Lower is preferred. Each section adds these terms, then rounds the cost and reported hand distances separately to two decimals. Default weights and thresholds are exported as `placementDefaults`. The optional fifth argument of `place` overrides them for a run.

| Contribution | Cost |
| --- | --- |
| Hand travel | 1 per pad width, summed over both hands |
| Conflicts and difficulties | 10,000 per conflict and 4 per difficult transition |
| Alternation | Per same-finger reuse, 1.5 × max(0, 1 − onset gap in ms / 250) |
| Hand preference | 2.25 per strike with the other hand |
| Finger preference | Per strike, 0 for index or middle, 0.3 for ring, 0.6 for little finger, 0.9 for thumb |
| Alignment | Per strike, 0.14 × column offset from the preferred finger column plus 0.06 × absolute row offset from row 3. Preferred thumb-to-little columns are 4,3,2,1,0 on the left and 3,4,5,6,7 on the right |
| Continuity | 5 per relocated key, 20 extra for a relocated anchor and 2 per shared key that changes hand or finger |
| Anchor targets | For each kick and snare, multiply the sum of 25 for a displaced pad and 12 for a different finger by (1 + strikes on this key / 16). Targets are 51/L2 and 50/L3 |

The search is a bounded heuristic. Costs depend strongly on event count and any hard conflicts. Raw distances, difficult gaps and actual grip issues are more useful than an overall percentage change in cost. A shorter path can lose to a stable backbeat or better finger assignment. The model assumes automatic bank changes, one finger per pad within a bank and known note releases. It checks incoming holds from the immediately preceding section. Review any imported sustain spanning multiple bank changes separately. It cannot establish comfort, fatigue, device latency or hardware behavior.
