import { describe, expect, it } from 'vitest';
import { SFX_COOLDOWN_SEC, SFX_MAX_VOICES, SFX_OPTIONS, SFX_PEAK, SfxLimiter, SfxTrack, cameraLevel, mixInto, nodeSfx, sfxDurationSec, sfxSamples } from '../sfx';

const peak = (s: Float32Array): number => s.reduce((top, v) => Math.max(top, Math.abs(v)), 0);

describe('node sound effects', () => {
  it('makes each sound short, at the set level, silent at both ends', () => {
    for (const { id } of SFX_OPTIONS) {
      const samples = sfxSamples(id);
      expect(samples.length).toBe(Math.round(sfxDurationSec(id) * 48_000));
      expect(peak(samples)).toBeCloseTo(SFX_PEAK, 4);
      expect(Math.abs(samples[0]!)).toBe(0);
      expect(Math.abs(samples[samples.length - 1]!)).toBe(0);
    }
  });

  it('keeps a node quiet during its cooldown but not its neighbours', () => {
    const limiter = new SfxLimiter();
    expect(limiter.allow('a', 'pop', 1)).toBe(true);
    expect(limiter.allow('a', 'pop', 1 + SFX_COOLDOWN_SEC / 2)).toBe(false);
    expect(limiter.allow('b', 'pop', 1 + SFX_COOLDOWN_SEC / 2)).toBe(true);
    expect(limiter.allow('a', 'pop', 1 + SFX_COOLDOWN_SEC)).toBe(true);
  });

  it('caps the voices until one has finished', () => {
    const limiter = new SfxLimiter();
    for (let i = 0; i < SFX_MAX_VOICES; i++) expect(limiter.allow(`n${i}`, 'chime', 0)).toBe(true);
    expect(limiter.allow('extra', 'chime', 0.2)).toBe(false);
    expect(limiter.allow('extra', 'chime', sfxDurationSec('chime') + 0.01)).toBe(true);
  });

  it('starts over when the clock jumps back', () => {
    const limiter = new SfxLimiter();
    limiter.allow('a', 'pop', 10);
    expect(limiter.allow('a', 'pop', 0)).toBe(true);
  });

  it('adds into existing sound without leaving full scale or the buffer', () => {
    const channel = new Float32Array([0.9, 0.9, 0]);
    mixInto([channel], new Float32Array([0.5, -0.5, 0.25, 0.25]), 0);
    expect([...channel].map((v) => Math.round(v * 100) / 100)).toEqual([1, 0.4, 0.25]);
  });

  it('writes an export effect at its video time', () => {
    const channel = new Float32Array(48_000);
    const track = new SfxTrack();
    track.attach([channel], 48_000);
    track.setTime(0.5);
    track.play('a', 'pop');
    expect(peak(channel.subarray(0, 24_000))).toBe(0);
    expect(peak(channel.subarray(24_000))).toBeCloseTo(SFX_PEAK, 4);
  });

  it('follows the camera: near and centred is loud, far or out of frame is not', () => {
    const frame = { x: 0, y: 0, w: 1920, h: 1080 };
    const at = (zoom: number, x = 960): number => cameraLevel(x, 540, 44 * zoom, frame);
    expect(at(2)).toBeCloseTo(1);
    expect(at(3)).toBe(1);
    expect(at(1)).toBeCloseTo(0.354, 2);
    expect(at(0.5)).toBe(0);
    expect(at(2, 1920)).toBeCloseTo(0.2);
    expect(at(2, 2000)).toBe(0);
    // Every step of zoom between the two ends is clearly louder.
    for (const [from, to] of [[0.7, 1], [1, 1.4], [1.4, 2]] as const) expect(at(to)).toBeGreaterThan(at(from) * 1.4);
  });

  it('writes an export effect at the level asked for', () => {
    const channel = new Float32Array(48_000);
    const track = new SfxTrack();
    track.attach([channel], 48_000);
    track.play('a', 'tap', 0.5);
    expect(peak(channel)).toBeCloseTo(SFX_PEAK / 2, 4);
  });

  it('starts sinks at full volume and every other node off', () => {
    const unset = { getNodeSound: () => undefined, getNodeSoundVolume: () => undefined };
    expect(nodeSfx(unset, { id: 'a', kind: 'sink' })).toEqual({ sound: 'pop', volume: 1 });
    expect(nodeSfx(unset, { id: 'b', kind: 'source' })).toEqual({ sound: 'pop', volume: 0 });
    const set = { getNodeSound: () => 'morse' as const, getNodeSoundVolume: () => 0 };
    expect(nodeSfx(set, { id: 'a', kind: 'source' })).toEqual({ sound: 'morse', volume: 0 });
  });

  it('lets a Morse pattern finish before the node starts it again', () => {
    const limiter = new SfxLimiter();
    expect(limiter.allow('a', 'morse', 0)).toBe(true);
    expect(limiter.allow('a', 'morse', 0.3)).toBe(false);
    expect(limiter.allow('a', 'morse', 0.5)).toBe(true);
  });
});
