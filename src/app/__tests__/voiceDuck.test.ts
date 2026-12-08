import { describe, expect, it } from 'vitest';
import { VoiceActivity, speakingBetween, speechSpans, type Span } from '../voiceDuck';

const RATE = 1000;
/** Silence with a tone between the given seconds. */
function signal(totalSec: number, ...loud: [number, number][]): Float32Array {
  const out = new Float32Array(totalSec * RATE);
  for (const [from, to] of loud) for (let i = from * RATE; i < to * RATE; i++) out[i] = i % 2 ? 0.4 : -0.4;
  return out;
}

describe('voiceover ducking', () => {
  it('finds the spoken stretches and bridges short gaps', () => {
    const spans = speechSpans(signal(10, [1, 2], [2.3, 3], [6, 7]), RATE);
    expect(spans).toHaveLength(2);
    expect(spans[0]!.startSec).toBeCloseTo(1);
    expect(spans[0]!.endSec).toBeCloseTo(3);
    expect(spans[1]!.startSec).toBeCloseTo(6);
  });

  it('hears nothing in a silent file', () => {
    expect(speechSpans(signal(3), RATE)).toEqual([]);
  });

  it('places the speech on the Timeline through the clip', () => {
    const spans: Span[] = [{ startSec: 5, endSec: 8 }];
    const clip = { url: 'a', startSec: 20, sourceOffsetSec: 4, durationSec: 2 };
    const at = (sec: number): boolean => speakingBetween([clip], () => spans, sec, sec);
    expect(at(20.5)).toBe(false);
    expect(at(21.5)).toBe(true);
    // The clip ends before the file's speech does.
    expect(at(22.5)).toBe(false);
    expect(speakingBetween([{ ...clip, gain: 0 }], () => spans, 21.5, 21.5)).toBe(false);
  });

  it('answers from the files it has listened to', async () => {
    const voice = new VoiceActivity(async () => [{ startSec: 1, endSec: 2 }]);
    const clips = [{ url: 'a', startSec: 0, durationSec: 10 }];
    await voice.prepare(clips);
    expect(voice.speakingAt(clips, 0.8, 0.1)).toBe(true);
    expect(voice.speakingAt(clips, 5, 0.1)).toBe(false);
  });
});
