/**
 * The Timeline's audio line as clips: windows into imported audio files.
 * Splitting, trimming, moving and fading only ever change these numbers; the
 * file itself is read, never written. Pure, so editing, playback, export and
 * saving all agree.
 */

export interface AudioClip {
  id: string;
  /** Which imported file this is a window into. */
  assetId: string;
  /** Where it starts on the Timeline. */
  startTimeSec: number;
  /** Where in the file it starts. */
  sourceOffsetSec: number;
  durationSec: number;
  fadeInSec: number;
  fadeOutSec: number;
  /** Volume, 1 = as recorded. */
  gain: number;
}

export interface AudioAssetSaved {
  id: string;
  name: string;
  /** Absolute path on this computer (desktop app only). */
  path?: string;
  /** Length of the whole file, so a missing one keeps its trim limits. */
  durationSec?: number;
}

export interface AudioTrackSaved {
  audioAssets: AudioAssetSaved[];
  audioClips: AudioClip[];
}

/** What earlier versions stored: whole files only, never cut. */
export interface GuideClipSaved {
  name: string;
  path?: string;
  startSec: number;
  durationSec?: number;
}

/** The very first version: one file at 0:00. */
export interface GuideAudioSaved {
  name: string;
  path?: string;
}

export interface SavedAudioFields {
  audioAssets?: AudioAssetSaved[];
  audioClips?: AudioClip[];
  guideClips?: GuideClipSaved[];
  guideAudio?: GuideAudioSaved;
}

/** Shortest clip a split or trim may leave. */
export const MIN_CLIP_SEC = 0.1;
/** Applied at both edges of every clip when played or exported, so a cut
 * never clicks. */
export const MICRO_FADE_SEC = 0.008;

export function clipEndSec(c: Pick<AudioClip, 'startTimeSec' | 'durationSec'>): number {
  return c.startTimeSec + c.durationSec;
}

const tidy = (sec: number): number => Math.round(sec * 1e6) / 1e6;

let idSeq = 0;
export function newAudioId(prefix: 'aa' | 'ac'): string {
  return `${prefix}-${Date.now().toString(36)}-${(++idSeq).toString(36)}-${Math.floor(Math.random() * 1e4).toString(36)}`;
}

export function newClip(id: string, assetId: string, startTimeSec: number, durationSec: number): AudioClip {
  return { id, assetId, startTimeSec, sourceOffsetSec: 0, durationSec, fadeInSec: 0, fadeOutSec: 0, gain: 1 };
}

/** Where a newly added file goes: right after the last clip. */
export function appendStartSec(clips: readonly AudioClip[]): number {
  return clips.reduce((end, c) => Math.max(end, clipEndSec(c)), 0);
}

/** Sorts by start and pushes right any clip that would overlap the one
 * before it, in place. */
export function resolveOverlaps(clips: AudioClip[]): void {
  clips.sort((a, b) => a.startTimeSec - b.startTimeSec);
  let cursor = 0;
  for (const c of clips) {
    if (c.startTimeSec < cursor - 1e-6) c.startTimeSec = cursor;
    cursor = clipEndSec(c);
  }
}

/** The free space around a clip: the end of the one before and the start of
 * the one after. Clips never overlap or jump past each other. */
function room(clips: readonly AudioClip[], clip: AudioClip): { from: number; to: number } {
  let from = 0;
  let to = Infinity;
  for (const o of clips) {
    if (o.id === clip.id) continue;
    if (o.startTimeSec < clip.startTimeSec) from = Math.max(from, clipEndSec(o));
    else to = Math.min(to, o.startTimeSec);
  }
  return { from, to };
}

/** Magnetic points for a drag; leave undefined to place freely. */
export interface Snap {
  targets: readonly number[];
  thresholdSec: number;
}

/** The smallest shift that puts one of `edges` on a target, or 0. */
export function snapShift(edges: readonly number[], snap: Snap | undefined): number {
  let best = 0;
  let distance = Infinity;
  if (!snap) return 0;
  for (const edge of edges) {
    for (const target of snap.targets) {
      const d = Math.abs(target - edge);
      if (d <= snap.thresholdSec && d < distance) {
        distance = d;
        best = target - edge;
      }
    }
  }
  return best;
}

const clamp = (x: number, lo: number, hi: number): number => Math.max(lo, Math.min(x, hi));

/** Where a clip dragged towards `desiredSec` ends up. */
export function movedStart(clips: readonly AudioClip[], id: string, desiredSec: number, snap?: Snap): number {
  const clip = clips.find((c) => c.id === id);
  if (!clip) return desiredSec;
  const { from, to } = room(clips, clip);
  const snapped = desiredSec + snapShift([desiredSec, desiredSec + clip.durationSec], snap);
  return tidy(clamp(snapped, from, Math.max(from, to - clip.durationSec)));
}

/** Keeps the two fades inside the clip without overlapping. */
export function clampFades(c: AudioClip): AudioClip {
  const fadeInSec = clamp(c.fadeInSec, 0, c.durationSec);
  const fadeOutSec = clamp(c.fadeOutSec, 0, c.durationSec - fadeInSec);
  return { ...c, fadeInSec: tidy(fadeInSec), fadeOutSec: tidy(fadeOutSec) };
}

/** A clip with its left or right edge dragged to `desiredSec` on the
 * Timeline. The sound stays where it is; only the window onto it changes.
 * `assetDurationSec` is the whole file's length. */
export function trimmedClip(
  clips: readonly AudioClip[],
  id: string,
  edge: 'start' | 'end',
  desiredSec: number,
  assetDurationSec: number,
  snap?: Snap,
): AudioClip | undefined {
  const clip = clips.find((c) => c.id === id);
  if (!clip) return undefined;
  const { from, to } = room(clips, clip);
  const wanted = desiredSec + snapShift([desiredSec], snap);
  const end = clipEndSec(clip);
  if (edge === 'start') {
    // Not before the file begins, nor into the clip on the left.
    const lowest = Math.max(from, clip.startTimeSec - clip.sourceOffsetSec);
    const start = clamp(wanted, lowest, Math.max(lowest, end - MIN_CLIP_SEC));
    const delta = start - clip.startTimeSec;
    return clampFades({ ...clip, startTimeSec: tidy(start), sourceOffsetSec: tidy(Math.max(0, clip.sourceOffsetSec + delta)), durationSec: tidy(clip.durationSec - delta) });
  }
  const fileEnd = clip.startTimeSec + Math.max(clip.durationSec, assetDurationSec - clip.sourceOffsetSec);
  const highest = Math.min(to, fileEnd);
  const newEnd = clamp(wanted, Math.min(highest, clip.startTimeSec + MIN_CLIP_SEC), highest);
  return clampFades({ ...clip, durationSec: tidy(newEnd - clip.startTimeSec) });
}

export function canSplit(clip: AudioClip, atSec: number): boolean {
  return atSec - clip.startTimeSec >= MIN_CLIP_SEC - 1e-6 && clipEndSec(clip) - atSec >= MIN_CLIP_SEC - 1e-6;
}

/** The two halves of a clip cut at `atSec`, or null if the cut is outside it
 * or would leave a sliver. The left half keeps the id and the fade in. */
export function splitClip(clip: AudioClip, atSec: number, rightId: string): [AudioClip, AudioClip] | null {
  if (!canSplit(clip, atSec)) return null;
  const leftSec = tidy(atSec - clip.startTimeSec);
  const left = clampFades({ ...clip, durationSec: leftSec, fadeOutSec: 0 });
  const right = clampFades({
    ...clip,
    id: rightId,
    startTimeSec: tidy(clip.startTimeSec + leftSec),
    sourceOffsetSec: tidy(clip.sourceOffsetSec + leftSec),
    durationSec: tidy(clip.durationSec - leftSec),
    fadeInSec: 0,
  });
  return [left, right];
}

/** What a clip needs to be heard. */
export interface PlayShape {
  durationSec: number;
  fadeInSec?: number;
  fadeOutSec?: number;
  gain?: number;
}

function fadeLengths(c: PlayShape): { fadeIn: number; fadeOut: number } {
  const half = c.durationSec / 2;
  const fadeIn = Math.max(c.fadeInSec ?? 0, Math.min(MICRO_FADE_SEC, half));
  const fadeOut = Math.max(c.fadeOutSec ?? 0, Math.min(MICRO_FADE_SEC, half));
  const scale = Math.min(1, c.durationSec / (fadeIn + fadeOut));
  return { fadeIn: fadeIn * scale, fadeOut: fadeOut * scale };
}

/** Volume `localSec` into a clip. */
export function gainAt(c: PlayShape, localSec: number): number {
  if (localSec < 0 || localSec > c.durationSec) return 0;
  const { fadeIn, fadeOut } = fadeLengths(c);
  const rise = fadeIn > 0 ? Math.min(1, localSec / fadeIn) : 1;
  const fall = fadeOut > 0 ? Math.min(1, (c.durationSec - localSec) / fadeOut) : 1;
  return (c.gain ?? 1) * Math.max(0, Math.min(rise, fall));
}

export interface GainPoint {
  /** Seconds after the piece starts sounding. */
  atSec: number;
  value: number;
}

/** The volume line for a clip played from `intoSec` inside it: straight ramps
 * between these points. Joining mid-clip also ramps up from silence. */
export function gainEnvelope(c: PlayShape, intoSec: number): GainPoint[] {
  const { fadeIn, fadeOut } = fadeLengths(c);
  const length = c.durationSec - intoSec;
  if (length <= 0) return [];
  const first = intoSec > 0 ? Math.min(c.durationSec, intoSec + Math.min(MICRO_FADE_SEC, length / 2)) : 0;
  const points: GainPoint[] = [{ atSec: 0, value: 0 }];
  if (first > intoSec) points.push({ atSec: first - intoSec, value: gainAt(c, first) });
  for (const local of [fadeIn, c.durationSec - fadeOut, c.durationSec]) {
    if (local > first + 1e-9) points.push({ atSec: local - intoSec, value: gainAt(c, local) });
  }
  return points;
}

const num = (v: unknown, fallback: number): number => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);

/**
 * The audio line of a saved project, whichever version wrote it. A clip with
 * `durationSec` 0 means "the whole file", for saves that never recorded a
 * length.
 */
export function readAudioTrack(saved: SavedAudioFields): AudioTrackSaved {
  if (Array.isArray(saved.audioClips)) {
    const assets = (Array.isArray(saved.audioAssets) ? saved.audioAssets : []).filter((a) => a && typeof a.id === 'string');
    const known = new Set(assets.map((a) => a.id));
    const clips = saved.audioClips
      .filter((c) => c && typeof c.id === 'string' && known.has(c.assetId))
      .map((c) => ({
        id: c.id,
        assetId: c.assetId,
        startTimeSec: Math.max(0, num(c.startTimeSec, 0)),
        sourceOffsetSec: Math.max(0, num(c.sourceOffsetSec, 0)),
        durationSec: Math.max(0, num(c.durationSec, 0)),
        fadeInSec: Math.max(0, num(c.fadeInSec, 0)),
        fadeOutSec: Math.max(0, num(c.fadeOutSec, 0)),
        gain: Math.max(0, num(c.gain, 1)),
      }));
    return { audioAssets: assets, audioClips: clips };
  }
  const legacy: GuideClipSaved[] =
    saved.guideClips && saved.guideClips.length > 0 ? saved.guideClips : saved.guideAudio?.name ? [{ ...saved.guideAudio, startSec: 0 }] : [];
  const audioAssets: AudioAssetSaved[] = [];
  const audioClips = legacy.map((g, i) => {
    const durationSec = Math.max(0, num(g.durationSec, 0));
    const asset: AudioAssetSaved = { id: `aa-${i + 1}`, name: g.name };
    if (g.path !== undefined) asset.path = g.path;
    if (durationSec > 0) asset.durationSec = durationSec;
    audioAssets.push(asset);
    return newClip(`ac-${i + 1}`, asset.id, Math.max(0, num(g.startSec, 0)), durationSec);
  });
  return { audioAssets, audioClips };
}
