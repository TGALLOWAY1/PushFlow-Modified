import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { Action, Plan } from '../../performance/types';
import { createTicker, START_LEAD } from '../audio/transportEngine';
import { positionAt, type TransportRun } from '../audio/transportMath';
import { PerformanceSynth } from './performanceSynth';
import { liveClip, playbackScore, type PlaybackMode } from './playbackScore';

interface Playback {
  playing: boolean;
  mode: PlaybackMode;
  tick: number;
  remaining: number;
  error: string | null;
}
const idle: Playback = { playing: false, mode: 'reference', tick: 0, remaining: 0, error: null };

export function usePlayback(plan: Plan) {
  const { song } = plan.project;
  const [state, setState] = useState(idle);
  const [ticker] = useState(() => createTicker());
  const active = useRef<{ run: TransportRun; mode: PlaybackMode } | null>(null);
  const context = useRef<AudioContext | null>(null);
  const synth = useRef<PerformanceSynth | null>(null);
  const held = useRef(new Map<Action, () => void>());

  const releaseAll = useCallback(() => {
    held.current.forEach((release) => release());
    held.current.clear();
  }, []);
  const halt = useCallback(() => {
    ticker.stop();
    active.current = null;
    releaseAll();
    synth.current?.silence();
  }, [ticker, releaseAll]);
  const stop = useCallback(() => {
    halt();
    setState((old) => ({ ...old, playing: false, remaining: 0 }));
  }, [halt]);

  useLayoutEffect(() => {
    setState(idle);
    return () => {
      halt();
      synth.current?.dispose();
      synth.current = null;
    };
  }, [halt, plan.version]);

  useEffect(() => {
    window.addEventListener('blur', releaseAll);
    return () => {
      window.removeEventListener('blur', releaseAll);
      ticker.dispose();
      void context.current?.close();
      context.current = null;
    };
  }, [releaseAll, ticker]);

  function ensureAudio() {
    const unavailable = () => {
      halt();
      setState({ ...idle, error: 'Could not start Web Audio. Check browser audio permissions.' });
    };
    try {
      const ctx = (context.current ??= new AudioContext());
      const audio = (synth.current ??= new PerformanceSynth(ctx, song.voices));
      if (ctx.state === 'suspended') {
        void ctx.resume().catch(() => {
          if (synth.current === audio) unavailable();
        });
      }
      return { ctx, audio };
    } catch {
      unavailable();
      return null;
    }
  }

  function play(mode: PlaybackMode, from: number, end: number, rate: number, loop: boolean, countIn: boolean) {
    if (!(rate > 0 && end > from)) return;
    halt();
    const engine = ensureAudio();
    if (!engine) return;
    const { ctx, audio } = engine;
    const score = playbackScore(plan, mode, from, end, rate, loop, countIn);
    const scheduler = audio.schedule(score);
    const run = score.run(ctx.currentTime + START_LEAD);
    active.current = { run, mode };
    scheduler.start(run);
    function update() {
      const now = ctx.currentTime;
      scheduler.tick(now);
      const heard = now - (ctx.outputLatency || ctx.baseLatency || 0);
      const { position, ended } = positionAt(run, heard);
      const remaining =
        run.countIn && heard < run.anchorClock
          ? Math.min(run.countIn.beats, Math.ceil((run.anchorClock - heard) / run.countIn.beatClock))
          : 0;
      if (ended) {
        ticker.stop();
        active.current = null;
        releaseAll(); // let the scheduled release tails ring naturally
      }
      setState({ mode, playing: !ended, tick: score.clock.tick(position), remaining, error: null });
    }
    update();
    ticker.start(update);
  }

  function release(action: Action) {
    held.current.get(action)?.();
    held.current.delete(action);
  }

  function trigger(action: Action) {
    const current = active.current;
    if (current && (current.mode !== 'practice' || context.current!.currentTime < current.run.anchorClock)) return;
    const clip = liveClip(song, action, current?.run.rate ?? 1);
    if (clip.length === 0) return;
    const engine = ensureAudio();
    if (!engine) return;
    release(action);
    const now = engine.ctx.currentTime;
    for (const item of clip) {
      const up = engine.audio.strike(
        item.note,
        now + item.time,
        item.duration,
        action.held && action.role !== 'phrase',
      );
      if (up) held.current.set(action, up);
    }
  }

  function setMacro(voice: string, value: number) {
    ensureAudio()?.audio.setCutoff(voice, value);
  }

  return { ...state, play, stop, trigger, release, setMacro };
}
