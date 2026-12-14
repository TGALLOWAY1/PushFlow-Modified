import { Midi } from '@tonejs/midi';

/** Shared decoder before either editor-specific identity policy is applied. */
export function readMidi(bytes: ArrayBuffer | Uint8Array) {
  return new Midi(bytes);
}
