# From a song to a Push 3 performance

## Run it

Run the app with Node 22.12 or later. If you have built the examples using `npm run songs:all`, you can also open `results/PushFlow.html` in a current desktop browser.

```bash
npm ci
npm run dev
```

Choose **Performance Gallery** in the library. The Vite development route is `/performances`. The gallery starts from saved MIDI and computes the arrangements on this machine. No API key, MIDI device or sample pack is needed. The HTML edition embeds the same React gallery, source files and fonts. It leaves out the rest of the project library.

Use the play icon on any cover to hear four synthesized bars of Drop A. Search by song, style, key or tempo, or use the skill filter. Choose **Start practice** on the featured session for the rehearsal track. Open a song card to start in Workspace.

1. Open **Relay**. Hybrid starts on Drop A, bank B04, bars 25–40. Each pad shows the hand, finger and physical MIDI note. L2 is the left index and R3 is the right middle finger. The repository uses MIDI 36 = C1 and 60 = C3.
2. Choose **Song map** to preview the source, review the sounds or rename, split and merge sections. Use **Import MIDI** in the gallery for another MIDI file. Standard MIDI type 0 or 1 with PPQ timing is supported. A named track per sound works best. Review automatic classifications, especially for generic track names. An unmarked song gets editable eight-bar sections.
3. In **Plan**, select Song, Section or Passage. Change the live roles, slice duration, active pads, simultaneous actions, track changes or brightness controls. The settings shown come from the first selected bar. Protect a part to keep independent live hits. Lock choices to preserve the effective settings by bar. Unlock or clear local overrides deliberately. Omission requires confirmation.
4. Try “Simplify this drop but keep the bass live.” The assistant recognizes preset and sound keywords within the selected scope. It uses local rules. No language model is called. Edit the temporary proposal, audition it, apply it or discard it. Undo restores the previous working copy. Locked bars keep their choices.
5. Use **Workspace** to follow the timeline. Select an event to inspect its sources and pad, or select a pad to highlight its occurrences. Drag to move or swap, double-click to rename, and lock a position in the detail area. A lock follows an anchor between hits and a single clip. Separate rolls have their own pads. Unused pads stay empty.
6. Use **Reference** to hear all approved events. **Play along** plays only automatic backing and accepts live presses on the rehearsal grid. The section strip shows MIDI activity by velocity. In Rehearsal, play when notes reach the yellow line. Notes stacked at the same time are played together. Turn on **Keyboard** for optional computer keys labeled on the pads and rows. These letter assignments reflect the current bank and instrument, so watch for a change when the route switches. A pad without a shortcut is still playable by touch or pointer. Choose **All MIDI** to see the backing and live parts together. Hold instrument and sustained patch keys, then release. One-shots and launched phrases finish independently. Choose section, passage, transition (last two bars into the next two) or song. Turn on looping and practice at a lower rate. The optional one-measure count-in applies to Play along. Browsing during playback suspends manual input until **Follow active** returns to the transport.
7. On Relay, bars 25–28 use live pads. At bar 29 an automatic route arms Pulse and launches drum backing. Play the highlighted instrument keys with the indicated fingers. A left-hand filter sweep is optional where a free window was found. At bar 37 the drum backing stops, the filter resets and the pads return. The switch uses the transport clock and needs no physical button press. **Practice riff** selects bars 29–36.
8. In **Build & assets**, inspect unresolved items and change status. Rebuild commits the working performance copy. **Export ZIP** saves it. Reopen its ZIP or plan.json in the gallery. Edits are session-scoped until exported. Keep the original song separately.

## File and routing contract

- The original project, editor layouts and authored Performance Route are unchanged. This is a separate performance copy. The shared Tone decoder runs before the two workflows apply their different sound grouping rules. A catalog entry supplies musical interpretation and feature ranges. The planner derives destinations from the notes. In the gallery a patch owns many pitches and voices stay distinct across tracks, even at the same pitch.
- In `plan.json`, bar ranges are zero-based with an exclusive end. The UI counts from 1. Times are integer ticks from song start, with PPQ, tempo events in microseconds per quarter and meter events in the song. Each action owns one or more indices into `project.song.notes`. Chords and overlapping tracks retain separate events. No audio slicing takes place.
- A phrase groups one voice in a quarter, half or bar window. A manual phrase choice paired with the individual-hit setting uses a whole bar. Its launch falls on the window boundary, preserving any leading silence. Replay each constituent at its original tick minus the launch tick, with original velocity, pitch and duration. A rack pad may trigger different notes or clip contents by occurrence. Use the bank, voice and nearest scored onset to identify a manual trigger. An instrument key always emits its indicated pitch.
- Simple groups drums. Hybrid keeps drum anchors and bass attacks, assigns timed clips to hats, fills and dense snare rolls, and makes room for featured instruments. Expressive keeps more attacks separate. Automatic overload handling first reserves explicit requests and prioritizes groove anchors and bass. Excess events move to backing with reasons. A section has at most 64 physical keys. Each bar observes its budget, and the bank ceiling is the highest budget in that section. Switch limits count route changes within a bank, reserving a return. A long manual hold crossing two bank boundaries is routed to backing for review.
- `performance.mid` contains manual destinations, `backing.mid` contains automatic notes, and `reference.mid` combines both. Use only one of these two listening setups — reference alone, or backing with the performer. `tracks/` isolates each source voice with its final routing. Each bank contains local-time clips, tracks, a mapping with launch and route cues, and an SVG guide. Note ownership follows onset. Notes ringing beyond a boundary retain their releases.
- The physical note numbers use PushFlow’s 64-pad Drum Rack layout. The four 4×4 blocks start at 36 (lower left), 52 (upper left), 68 (lower right) and 84 (upper right). Banks reuse that range, with playback selecting the scheduled map. Bank and route cues are automatic. A macro cue gives its hand and time window. The optional low-pass control uses configured values in Hz with a reset on exit. No CC mapping is assumed. The section optimizer and baseline are documented in [the ergonomics notes](performance-ergonomics.md).
- A change computes a new working revision. Unchanged pages with the same incoming hand state reuse their plans and placements. Guide and package export stay unavailable until the working and built versions match. Collection writes the global version to every clip, mapping and guide. Page revisions identify local content. Reopening recomputes and checks the saved version. Resolve conflicting hands before playing. Same-finger collisions block package creation.

## Reproduce the evidence

Use Python 3.10+ and the project’s Playwright Chromium. Set `PW_CHROMIUM` to the executable path for a system Chromium, or install the project browser with `npx playwright install chromium`.

```bash
npm run songs:all
npm run build
npm run check:no-test-hook
npm run test:run
```

- `npm run songs:compose` writes the ten type-1 scores and manifests to `public/performances`. The authored patterns are deterministic.
- `npm run songs:build` runs the production pipeline and focused tests. The independent Python reader checks the saved inputs and exports, including note pairs, landmarks, ownership, gate lengths, mappings, finger holds, handoffs and exact reconstruction. Run `python3 scripts/validate-performances.py --sources-only` to check just the compositions.
- `npm run songs:gallery` runs the UI and Web Audio checks, saves the library, gallery, rehearsal and song screenshots, renders two-bar WAV previews and packages the HTML gallery. Its Chromium check loads the saved HTML bytes with networking disabled.
- `python3 scripts/bundle-performances.py` writes the overview, MIDI ZIP and complete ZIP after checking matching versions. The generated `results/` directory stays local. The bundle at `results/PushFlow-results.zip` includes all 30 cases.
- The independent musical audit is specific to these 4/4 scores. Unit tests also cover changing tempo and meter, identical pitches on different tracks, lock persistence, invalid exports, swaps and omissions.

## Integration boundary

This repository has no Ableton Live Set reader, writer, device bridge or live mapping read-back. The workflow accepts MIDI exported from a DAW. It cannot load or reconcile .als edits, collect source media, render commercial devices, arm external tracks, switch a physical rack, or verify Push hardware. The supplied browser instruments are substitutes. Backing is routed MIDI, with short synthesized examples. Original automation, pitch bends, pedal effects, audio stems and plug-in timbres require the original DAW. The measured layout diagnostics are model estimates. Test the intended setup with a performer before using it on stage.
