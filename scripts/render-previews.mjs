// After generating the performance packages, run node scripts/render-previews.mjs.
// PW_CHROMIUM can point at a local Chromium executable instead of Playwright's.
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { chromium } from 'playwright';
import { createServer } from 'vite';

const sampleRate = 22050;
const output = 'results/audio';
const catalog = JSON.parse(await readFile('public/performances/catalog.json', 'utf8'));

// Runs inside Chromium with the actual rehearsal scheduler and substitute synth.
async function preview({ id, sampleRate }) {
  const { playbackScore, liveClip } = await import('/src/ui/performance/playbackScore.ts');
  const { PerformanceSynth } = await import('/src/ui/performance/performanceSynth.ts');
  const plan = await (await fetch('/results/performances/' + id + '/Hybrid/plan.json')).json();
  const { song } = plan.project;
  const drop = plan.pages.find((p) => p.name === 'Drop A');
  const from = song.barTicks[drop.start];
  const to = song.barTicks[drop.start + 2];

  async function render(mode, playParts = false) {
    const score = playbackScore(plan, mode, from, to, 1, false, false);
    const origin = score.clock.seconds(from);
    const length = score.clock.seconds(to) - origin;
    const ctx = new OfflineAudioContext(1, Math.ceil(length * sampleRate), sampleRate);
    const synth = new PerformanceSynth(ctx, song.voices);
    const scheduler = synth.schedule(score);
    scheduler.start(score.run(0));
    for (let now = 0; now < length; now += 0.025) scheduler.tick(now);
    if (playParts) {
      for (const a of drop.actions) {
        if (a.tick >= to) continue;
        const at = score.clock.seconds(a.tick) - origin;
        for (const item of liveClip(song, a, 1)) {
          synth.strike(item.note, at + item.time, item.duration);
        }
      }
    }
    return (await ctx.startRendering()).getChannelData(0);
  }

  const audio = await render('reference');
  const rmsDifference = (other) =>
    Math.sqrt(audio.reduce((sum, s, i) => sum + (s - other[i]) ** 2, 0) / audio.length);
  const metrics = {
    samples: audio.length,
    peak: audio.reduce((p, s) => Math.max(p, Math.abs(s)), 0),
    sourceError: rmsDifference(await render('source')),
    reconstructionError: rmsDifference(await render('practice', true)),
    backingDifference: rmsDifference(await render('practice')),
  };
  // Fade the end of each two-bar excerpt to avoid a click on truncation.
  const pcm = new DataView(new ArrayBuffer(audio.length * 2));
  for (let i = 0; i < audio.length; i++) {
    const fade = Math.min(1, (audio.length - 1 - i) / (0.03 * sampleRate));
    pcm.setInt16(i * 2, Math.round(audio[i] * 32767 * fade), true);
  }
  let data = '';
  for (let i = 0; i < pcm.byteLength; i += 0x4000) {
    data += String.fromCharCode(...new Uint8Array(pcm.buffer.slice(i, i + 0x4000)));
  }
  return { version: plan.version, bar: drop.start + 1, metrics, base64: btoa(data) };
}

function wav(pcm) {
  const header = Buffer.alloc(44);
  header.write('RIFF');
  header.writeUInt32LE(pcm.length + 36, 4);
  header.write('WAVEfmt ', 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20); // PCM
  header.writeUInt16LE(1, 22); // mono
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36);
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}

const server = await createServer({ server: { host: '127.0.0.1', port: 5258, hmr: false } });
let browser;
try {
  await mkdir(output, { recursive: true });
  await server.listen();
  browser = await chromium.launch({ executablePath: process.env.PW_CHROMIUM });
  const page = await browser.newPage();
  await page.goto(server.resolvedUrls.local[0] + 'performances/catalog.json');
  const results = [];
  for (const { id, title } of catalog) {
    const { version, bar, metrics, base64 } = await page.evaluate(preview, { id, sampleRate });
    const { peak, sourceError, reconstructionError, backingDifference } = metrics;
    if (
      !(peak > 0 && peak <= 1 && sourceError < 1e-4 && reconstructionError < 1e-4 && backingDifference > 0.001)
    ) {
      throw Error(id + ' failed the preview check ' + JSON.stringify(metrics));
    }
    const file = id + '.wav';
    await writeFile(output + '/' + file, wav(Buffer.from(base64, 'base64')));
    results.push({ id, title, file, version, bar, metrics });
    console.log(
      title,
      version,
      'peak',
      peak.toFixed(3),
      'reconstruction RMS error',
      reconstructionError.toExponential(2),
    );
  }
  await writeFile(output + '/audio.json', JSON.stringify({ sampleRate, results }, null, 2) + '\n');
  const entries = results.map(
    (r) => '| [' + r.title + '](' + r.file + ') | ' + r.bar + '–' + (r.bar + 1) + ' | ' + r.version + ' |',
  );
  await writeFile(
    output + '/README.md',
    [
      '# Hybrid audio previews',
      '',
      'Each WAV contains the first two bars of Drop A at song tempo. The browser synthesizes substitute sounds using the saved plan. Files use 22,050 Hz mono 16-bit PCM with a 30 ms fade at the end.',
      '',
      '| Recording | Bars | Build |',
      '| --- | --- | --- |',
      ...entries,
      '',
      'After generating the performance packages, run `node scripts/render-previews.mjs` from the repository root. Use `PW_CHROMIUM=/usr/bin/chromium node scripts/render-previews.mjs` to select an installed Chromium.',
      '',
      'The checks in [audio.json](audio.json) compare each reference render against the source, backing alone, and backing plus live gestures triggered exactly on cue with their scored gates. Errors are RMS sample differences before the fade and PCM conversion. Source and reconstruction errors must stay below 0.0001. Backing must differ by more than 0.001. These measurements cover the substitute synth only.',
      '',
    ].join('\n'),
  );
} finally {
  await browser?.close();
  await server.close();
}
