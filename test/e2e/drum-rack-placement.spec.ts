/**
 * "Place as in Drum Rack": import a MIDI clip, put each Sound on the pad its
 * note plays in Push's 64-pad Drum Rack layout with one click, then Generate
 * from that layout.
 *
 * Import still places nothing (invariant 7); pitch chooses a pad only because
 * the user asked (invariant 5). TEST MIDI 1 is written at the bottom of the
 * rack (notes 0–14), so its window is the one scrolled down to C-2.
 */

import { test, expect } from './fixtures';
import { openTestMidi1, waitForAnalysis, chooseMethod, generateAndWait, shownPads } from './project';

/** TEST MIDI 1's seven notes on the rack scrolled to C-2: four to a row in the bottom-left block. */
const DRUM_RACK_PADS = ['0,0', '0,1', '1,0', '1,1', '3,0', '3,1', '3,2'];

test.describe('Place as in Drum Rack', () => {
  test('one click places every Sound on its note\'s pad as a draft, and one Undo takes it back', async ({ page, pf }) => {
    await openTestMidi1(page, pf);
    // Import placed nothing.
    expect(await shownPads(pf)).toEqual({});

    await page.getByRole('button', { name: 'Place as in Drum Rack' }).click();
    await expect.poll(async () => Object.keys(await shownPads(pf)).sort()).toEqual(DRUM_RACK_PADS);
    await expect(page.getByTestId('toast').filter({ hasText: 'Drum Rack' }))
      .toHaveText(/Placed 7 Sounds on their Drum Rack pads, with the rack scrolled to C-2 bottom-left/);

    const state = await pf.call('state');
    // A Working/Test Layout: the Active Layout is still empty, and each Sound sits on its own note's pad.
    expect(Object.keys(state.activeLayout.padToVoice)).toHaveLength(0);
    expect(state.workingLayout?.provenance).toBe('drum-rack');
    const noteAt = Object.fromEntries(Object.entries(state.workingLayout!.padToVoice).map(([pad, v]) => [pad, v.originalMidiNote]));
    expect(noteAt).toEqual({ '0,0': 0, '0,1': 1, '1,0': 4, '1,1': 5, '3,0': 12, '3,1': 13, '3,2': 14 });
    expect(state.instrumentConfig.bottomLeftNote).toBe(36);

    // The hint leaves once Sounds are placed, and the layout is analysed like any other.
    await expect(page.getByTestId('grid-place-hint')).toHaveCount(0);
    await waitForAnalysis(pf);

    const undo = page.getByTestId('undo-button');
    await expect(undo).toBeEnabled();
    await undo.click();
    expect(await shownPads(pf)).toEqual({});
    await expect(page.getByTestId('place-as-in-drum-rack')).toBeVisible();
  });

  test('Generate proposes candidates from the Drum Rack layout and leaves it as the draft', async ({ page, pf }) => {
    test.setTimeout(120_000);
    await openTestMidi1(page, pf);
    await page.getByRole('button', { name: 'Place as in Drum Rack' }).click();
    await waitForAnalysis(pf);
    const draft = await shownPads(pf);
    expect(Object.keys(draft).sort()).toEqual(DRUM_RACK_PADS);

    await chooseMethod(page, 'Greedy');
    await generateAndWait(page, pf);
    const after = await pf.call('state');
    expect(after.candidates.length).toBeGreaterThan(0);
    // Generate only proposes: the Drum Rack draft is still the layout edits go to.
    expect(Object.keys(after.workingLayout!.padToVoice).sort()).toEqual(DRUM_RACK_PADS);
  });
});
