import { test, expect } from './fixtures';

test('Relay · a played-back MIDI performance and backing reconstruct the synthesized drop', async ({ page }) => {
  await page.goto('/performances/relay.json');
  const result = await page.evaluate(async () => {
    const { importSong } = await import('/src/performance/importSong.ts');
    const { projectFor } = await import('/src/performance/project.ts');
    const { arrange } = await import('/src/performance/planner.ts');
    const { PerformanceSynth } = await import('/src/ui/performance/performanceSynth.ts');
    const { liveClip, playbackScore } = await import('/src/ui/performance/playbackScore.ts');
    const manifest = await (await fetch('/performances/relay.json')).json();
    const bytes = await (await fetch('/performances/relay.mid')).arrayBuffer();
    const song = importSong(new Uint8Array(bytes), 'relay.mid', manifest);
    const plan = arrange(projectFor(song, 'Hybrid'));
    const drop = plan.pages.find((p: { name: string }) => p.name === 'Drop A');
    const from = song.barTicks[drop.start];
    const to = song.barTicks[drop.start + 2];
    const rate = 0.75;
    const sampleRate = 44100;
    let phrases = 0;
    async function render(mode: string, addLive = false) {
      const score = playbackScore(plan, mode, from, to, rate, false, false);
      const length = (score.clock.seconds(to) - score.clock.seconds(from)) / rate;
      const ctx = new OfflineAudioContext(1, Math.ceil(length * sampleRate), sampleRate);
      const synth = new PerformanceSynth(ctx, song.voices);
      const scheduler = synth.schedule(score);
      scheduler.start(score.run(0));
      for (let now = 0; now < length; now += 0.025) scheduler.tick(now);
      if (addLive) {
        // Hit each manual action on cue with its scored gate, including real phrase clips.
        for (const action of drop.actions) {
          if (action.tick >= to) continue;
          const at = (score.clock.seconds(action.tick) - score.clock.seconds(from)) / rate;
          const clip = liveClip(song, action, rate);
          if (clip.length > 1) phrases++;
          for (const item of clip) synth.strike(item.note, at + item.time, item.duration);
        }
      }
      return (await ctx.startRendering()).getChannelData(0);
    }
    const source = await render('source');
    const rms = (other?: Float32Array) =>
      Math.sqrt(source.reduce((sum, s, i) => sum + (s - (other?.[i] ?? 0)) ** 2, 0) / source.length);
    return {
      source: rms(),
      referenceDifference: rms(await render('reference')),
      practiceDifference: rms(await render('practice')),
      withPlayedPartsDifference: rms(await render('practice', true)),
      phrases,
    };
  });
  expect(result.source).toBeGreaterThan(0.01);
  expect(result.referenceDifference).toBeLessThan(0.0001);
  expect(result.practiceDifference).toBeGreaterThan(0.01);
  expect(result.withPlayedPartsDifference).toBeLessThan(0.0001);
  expect(result.phrases).toBeGreaterThan(0);
});

test('a played lead key sustains until release and responds to the brightness macro', async ({ page }) => {
  await page.goto('/performances/relay.json');
  const result = await page.evaluate(async () => {
    const { PerformanceSynth } = await import('/src/ui/performance/performanceSynth.ts');
    const voices = (await (await fetch('/performances/relay.json')).json()).voices;
    async function sustainedEnergy(held: boolean, cutoff: number, lift = false) {
      const ctx = new OfflineAudioContext(1, 17640, 44100);
      const synth = new PerformanceSynth(ctx, voices);
      synth.setCutoff('lead', cutoff);
      const up = synth.strike({ voice: 'lead', pitch: 81, velocity: 100 }, 0.01, 0.04, held);
      if (lift) up();
      const samples = (await ctx.startRendering()).getChannelData(0);
      const sustain = samples.subarray(8820); // from 200 ms, well after the 40 ms MIDI gate
      return Math.sqrt(sustain.reduce((s, v) => s + v * v, 0) / sustain.length);
    }
    return {
      open: await sustainedEnergy(true, 8000),
      closed: await sustainedEnergy(true, 200),
      released: await sustainedEnergy(true, 8000, true),
      automated: await sustainedEnergy(false, 8000),
    };
  });
  expect(result.open).toBeGreaterThan(0.02);
  expect(result.closed).toBeLessThan(result.open / 4);
  expect(result.released).toBeLessThan(1e-5);
  expect(result.automated).toBeLessThan(1e-5);
});
