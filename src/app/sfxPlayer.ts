/** Node sound effects through the speakers, while the board is playing. */
import { SFX_RATE, sfxSamples, type SfxId } from '../skin/sfx';

let context: AudioContext | undefined;
const buffers = new Map<SfxId, AudioBuffer>();

export function playSfxAloud(id: SfxId, level = 1): void {
  if (typeof AudioContext === 'undefined') return;
  context ??= new AudioContext({ sampleRate: SFX_RATE });
  // A window that has not been clicked yet keeps its audio asleep.
  if (context.state === 'suspended') void context.resume();
  if (context.state !== 'running') return;
  let buffer = buffers.get(id);
  if (!buffer) {
    const samples = sfxSamples(id);
    buffer = context.createBuffer(1, samples.length, SFX_RATE);
    buffer.getChannelData(0).set(samples);
    buffers.set(id, buffer);
  }
  const node = context.createBufferSource();
  node.buffer = buffer;
  const volume = context.createGain();
  volume.gain.value = level;
  node.connect(volume);
  volume.connect(context.destination);
  node.start();
}
