import type { Note, Sound } from '../../performance/types';
import { createSeededRng } from '../../utils/seededRng';
import { RehearsalAudio } from '../audio/rehearsalAudio';
import { LookaheadScheduler } from '../audio/lookaheadScheduler';
import type { playbackScore } from './playbackScore';

/** Substitute timbres for MIDI-only material. Each voice owns a filter bus so
 * a knob can affect an already sounding instrument without changing its peers. */
export class PerformanceSynth {
  private readonly click: RehearsalAudio;
  private readonly master: GainNode;
  private readonly noise: AudioBuffer;
  private readonly voices = new Map<string, Sound>();
  private readonly filters = new Map<string, BiquadFilterNode>();
  private readonly active = new Set<AudioScheduledSourceNode>();

  constructor(
    private readonly ctx: BaseAudioContext,
    voices: Sound[],
  ) {
    this.click = new RehearsalAudio({ context: ctx });
    this.master = ctx.createGain();
    this.master.gain.value = 0.65; // headroom for layered kicks, sub and chords
    this.master.connect(ctx.destination);
    this.noise = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const data = this.noise.getChannelData(0);
    const random = createSeededRng(17);
    for (let i = 0; i < data.length; i++) data[i] = random() * 2 - 1;
    for (const v of voices) this.voices.set(v.id, v);
  }

  private bus(id: string) {
    let filter = this.filters.get(id);
    if (!filter) {
      filter = this.ctx.createBiquadFilter();
      filter.frequency.value = 8000;
      filter.connect(this.master);
      this.filters.set(id, filter);
    }
    return filter;
  }

  setCutoff(id: string, hz: number, when = this.ctx.currentTime) {
    this.bus(id).frequency.setTargetAtTime(Math.min(8000, Math.max(200, hz)), when, 0.008);
  }

  schedule(score: ReturnType<typeof playbackScore>) {
    return new LookaheadScheduler(
      {
        click: (when, downbeat) => this.click.scheduleClick(when, downbeat),
        hit: (id, when) => {
          const m = score.messages[Number(id)];
          if ('note' in m) this.strike(m.note, when, m.duration);
          else this.setCutoff(m.voice, m.cutoff, when);
        },
      },
      score.material,
    );
  }

  /** Returns a key-up handler for manually held patches only. One-shots and
   * symbolic phrases continue after the performer lifts a finger. */
  strike(note: Note, when: number, duration: number, held = false): (() => void) | undefined {
    const ctx = this.ctx;
    const voice = this.voices.get(note.voice)!;
    const velocity = note.velocity / 127;
    const pitch = 440 * 2 ** ((note.pitch - 69) / 12);
    let colour = 0;
    for (const letter of voice.id) colour = (31 * colour + letter.charCodeAt(0)) >>> 0;
    const output = this.bus(voice.id);
    const start = (src: AudioScheduledSourceNode, end?: number) => {
      this.active.add(src);
      src.onended = () => this.active.delete(src);
      src.start(when);
      if (end !== undefined) src.stop(end);
    };
    const transient = (hz: number, length: number, level: number, sweep?: number) => {
      const src = ctx.createBufferSource();
      src.buffer = this.noise;
      src.loop = true;
      const filter = ctx.createBiquadFilter();
      filter.type = 'highpass';
      filter.frequency.setValueAtTime(hz, when);
      if (sweep) filter.frequency.exponentialRampToValueAtTime(sweep, when + length);
      const env = ctx.createGain();
      env.gain.setValueAtTime(velocity * level, when);
      env.gain.exponentialRampToValueAtTime(0.0001, when + length);
      src.connect(filter).connect(env).connect(output);
      start(src, when + length);
    };

    switch (voice.role) {
      case 'hat':
        transient(5600, 0.105, 0.23);
        return;
      case 'crash':
        transient(3700, 1.5, 0.34);
        return;
      case 'fx':
        transient(6700, Math.max(0.28, duration), 0.29, 450);
        return;
    }
    const osc = ctx.createOscillator();
    const env = ctx.createGain();
    env.connect(output);
    const drum = (hz: number, length: number, level: number) => {
      osc.frequency.setValueAtTime(hz * 3.5, when);
      osc.frequency.exponentialRampToValueAtTime(hz, when + 0.038);
      env.gain.setValueAtTime(velocity * level, when);
      env.gain.exponentialRampToValueAtTime(0.0001, when + length);
      osc.connect(env);
      start(osc, when + length);
    };
    switch (voice.role) {
      case 'kick':
        transient(1800, 0.04, 0.17);
        drum(48, 0.46, 0.6);
        return;
      case 'snare':
        transient(1300, 0.33, 0.48);
        drum(185, 0.2, 0.24);
        return;
      case 'percussion':
        drum(170 + (colour % 350), 0.115, 0.24);
        return;
    }

    osc.frequency.value = pitch;
    let level = 0.13;
    if (voice.role === 'sub') {
      level = 0.23;
      osc.connect(env);
    } else if (voice.role === 'bass' || voice.role === 'chop') {
      const filter = ctx.createBiquadFilter();
      osc.type = colour % 2 ? 'square' : 'sawtooth';
      if (voice.role === 'chop') {
        filter.type = 'bandpass';
        filter.frequency.value = 520 + (colour % 1350);
        level = 0.21;
      } else {
        filter.Q.value = 5;
        filter.frequency.setValueAtTime(1500 + (colour % 1700), when);
        filter.frequency.exponentialRampToValueAtTime(190, when + Math.min(0.35, duration * 0.8));
      }
      osc.connect(filter).connect(env);
    } else {
      osc.type = voice.role === 'chord' ? 'triangle' : 'sawtooth';
      level = voice.role === 'chord' ? 0.065 : 0.095;
      osc.connect(env);
    }
    env.gain.setValueAtTime(0, when);
    env.gain.linearRampToValueAtTime(level * velocity, when + Math.min(0.008, duration / 2));
    const release = (at: number) => {
      env.gain.setTargetAtTime(0, at, 0.012);
      osc.stop(at + 0.08);
    };
    start(osc);
    if (held) return () => release(Math.max(when + 0.01, ctx.currentTime));
    release(when + duration);
  }

  dispose() {
    this.silence();
    this.master.disconnect();
    this.click.dispose();
  }

  silence() {
    this.click.cancelFrom(0);
    for (const source of this.active) source.stop();
    this.active.clear();
    for (const bus of this.filters.values()) bus.disconnect();
    this.filters.clear();
  }
}
