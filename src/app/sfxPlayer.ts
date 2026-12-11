/** Node sound effects through the speakers, while the board is playing. */
import { SFX_RATE, sfxSamples, transitionSamples, type SfxId, type TransitionSfxId } from '../skin/sfx';

let context: AudioContext | undefined;
const buffers = new Map<string, AudioBuffer>();

export function playSfxAloud(id: SfxId, level = 1): void {
  playAloud(id, () => sfxSamples(id), level);
}

export function playTransitionAloud(id: TransitionSfxId, level = 1): void {
  playAloud(`transition-${id}`, () => transitionSamples(id), level);
}

function playAloud(key: string, samplesOf: () => Float32Array, level: number): void {
  if (typeof AudioContext === 'undefined') return;
  context ??= new AudioContext({ sampleRate: SFX_RATE });
  // A window that has not been clicked yet keeps its audio asleep.
  if (context.state === 'suspended') void context.resume();
  if (context.state !== 'running') return;
  let buffer = buffers.get(key);
  if (!buffer) {
    const samples = samplesOf();
    buffer = context.createBuffer(1, samples.length, SFX_RATE);
    buffer.getChannelData(0).set(samples);
    buffers.set(key, buffer);
  }
  const node = context.createBufferSource();
  node.buffer = buffer;
  const volume = context.createGain();
  volume.gain.value = level;
  node.connect(volume);
  volume.connect(context.destination);
  node.start();
}
