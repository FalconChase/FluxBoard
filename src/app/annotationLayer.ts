import type { MotionSettings } from '../core/motion';
import type { Point } from '../floor/bezier';
import type { AnnotationIconKind } from '../skin/annotationIcons';
import type { ReactiveSettings } from '../skin/reactiveCharacter';
import { currentCharacterId, currentSlots } from '../skin/legacyAssets';
import type { BackdropSettings } from '../skin/backdrop';
import type { NodeId } from '../core/types';
import type { NumberStyleConfig } from '../skin/numberAnimator';
import type { OfficeSettings, WalkwaySettings } from '../skin/crowd';

/** Falcon, 2026-09-09: the INSERT tab's long-deferred "icon/label
 * overlays for explaining a flow" concept, scoped down to its first,
 * simplest useful shape — a free-floating icon + optional text label
 * dropped anywhere on the canvas, purely for annotation/explanation.
 * Explicitly NOT pinned to a path or a node this pass (Falcon: "free-
 * floating on canvas for now") — riding along a path is a later
 * extension of this same shape, not a rebuild.
 *
 * Deliberately outside Logic/Floor/Skin (design doc §2), same spirit
 * as sketchLayer.ts's planning sketches: an annotation carries zero
 * simulation meaning, isn't tied to any GraphModel node/edge id, and
 * nothing about it ever affects the sim. */
/** Re-exported from skin/annotationIcons.ts, which now derives this
 * union straight from the icon map's own keys (Falcon, 2026-09-09) --
 * kept as a re-export here rather than moving every import site over,
 * since App.tsx/FluxCanvas.tsx/Ribbon.tsx already import it from this
 * module. Imported (not just re-exported) so it's also usable below
 * in this file's own Annotation interface. */
export type { AnnotationIconKind };

import type { SlideFrom, TextAnimKind, TextAnimExit } from './textAnimation';
import type { CalloutSettings, MediaSettings } from './overlayEffects';

export type AnchorMode = 'board' | 'screen' | 'world';
export type ScreenPreset = 'top' | 'center' | 'bottom-third';
export type TimingMode = 'always' | 'timeline';

export type FrameShape = 'cutout' | 'oval' | 'book' | 'pill';
export type CaptionStyle = 'pill' | 'under' | 'off';

/** A media insert frame: a decorative picture of an author, a book or a
 * company. The picture is in `media`, the caption in `label`. Sizes are in
 * annotation size units; no ports, no simulation meaning. */
export interface FrameSettings {
  shape: FrameShape;
  width: number;
  height: number;
  /** Resting turn in degrees, clockwise. */
  rotation: number;
  /** 'cover' fills the shape and crops; 'contain' shows the whole picture. */
  fit: 'cover' | 'contain';
  /** Picture size inside the frame; 1 = just fitted. */
  zoom: number;
  /** -1..1: where the picture sits in the room it has to move. */
  offsetX: number;
  offsetY: number;
  /** Cutout only: what lifts it off the background. */
  effect: 'none' | 'shadow' | 'glow';
  glowColor: string;
  border: boolean;
  borderColor: string;
  /** Behind a see-through picture. Empty = nothing. */
  background: string;
  /** Rounded rectangle only: 0 = square corners, 1 = full pill. */
  roundness: number;
  /** Living motion; absent = holds still. */
  motion?: MotionSettings;
  captionStyle: CaptionStyle;
  captionSize: number;
  pillColor: string;
  pillTextColor: string;
  /** Text underneath. Empty = dark or light, to suit the canvas. */
  underColor: string;
}

export interface Annotation {
  /** Not drawn until a Reveal cue shows it. */
  initiallyHidden?: boolean;
  id: string;
  position: Point;
  /** Falcon, 2026-09-09 ("insert textbox feature"): 'icon' (the
   * original shape — a colored badge + glyph, optional label below
   * it) vs 'text' (plain text only, no glyph/badge at all). Optional
   * so every annotation created before this existed — all icon-kind —
   * parses unchanged; App.tsx/FluxCanvas treat a missing `kind` as
   * 'icon'. */
  /** Falcon, 2026-09-09 ("insert svgs or images for user custom"):
   * 'custom' draws a user-imported icon/image (skin/
   * customIconLibrary.ts) instead of a built-in glyph — looked up by
   * `customIconId` at render time so deleting/renaming a library
   * entry never requires touching every annotation that uses it. */
  kind?: 'icon' | 'text' | 'custom' | 'calendar' | 'callout' | 'media' | 'frame' | 'walkway' | 'office';
  /** 'walkway' only: a line that scenery people walk; `position` anchors it. */
  walkway?: WalkwaySettings;
  /** 'office' only: a room of desks for them; `position` its centre. */
  office?: OfficeSettings;
  /** Board annotations only: stays bright when a camera scene's spotlight
   * dims the board around it. Callout rings always do. */
  aboveSpotlight?: boolean;
  /** 'callout' only: the animated ring around something worth looking at. */
  callout?: CalloutSettings;
  /** 'media': a temporary image, GIF or video clip (mediaStore.ts).
   * 'frame': the picture inside it. */
  media?: MediaSettings;
  /** 'frame' only. */
  frame?: FrameSettings;
  /** Only meaningful when kind is 'icon' (or absent) — ignored for a
   * plain text box or a custom icon. */
  icon?: AnnotationIconKind;
  /** Only meaningful when kind is 'custom' — the CustomIconLibrary
   * entry to draw. If that entry has since been deleted, the
   * annotation renders a neutral "missing" placeholder rather than
   * silently vanishing or crashing (same "never render as nothing"
   * spirit as ObjectRegistry.resolve()'s fallback). */
  customIconId?: string;
  /** 'custom' only: drawn as a map or illustration behind the whole board,
   * `position` its centre. Absent = an ordinary annotation. */
  backdrop?: BackdropSettings;
  /** 'custom' only: how a reactive character picks its mood. A multi-
   * state picture reacts even without this (as 'auto'). */
  reactive?: ReactiveSettings;
  /** 'custom' only: opt-in living motion (core/motion.ts). Media frames keep
   * theirs in `frame`. */
  motion?: MotionSettings;
  /** Free text shown next to the icon (icon kind) or AS the whole
   * annotation (text kind) — optional for an icon annotation (an icon
   * alone is valid), effectively the whole point for a text one. */
  label?: string;
  /** Falcon, 2026-09-09 ("i notice that the text resizes when i
   * zoomed in and out like it has no fixed size ... adding font size
   * (to lock the sizing)"): a WORLD-space point size, same convention
   * as NODE_RADIUS -- multiplied by camera.zoom at render time, same
   * as every other on-canvas size, so text zooms consistently with
   * everything else instead of staying pinned to a fixed on-screen
   * pixel size while nodes/icons around it scale. Optional -- absent
   * defaults to ANNOTATION_DEFAULT_FONT_SIZE (FluxCanvas.tsx), same
   * convention as every other optional field here. */
  fontSize?: number;
  /** Falcon, 2026-09-09 asked for "font style" separately from
   * "type (bold, itallic)" -- this is the font-STYLE half (typeface
   * family); bold/italic below are the type/weight half. A plain CSS
   * font-family value (see ANNOTATION_FONT_FAMILIES in
   * annotationIcons.ts for the picker's actual choices) — optional,
   * defaults to the original system-ui sans-serif when absent. */
  fontFamily?: string;
  bold?: boolean;
  italic?: boolean;
  /** #rrggbb text color — optional, defaults to the standard dark
   * label color when absent. Ignored for an empty text box's faint
   * "Text" placeholder, which always renders in its own muted gray
   * regardless of this setting. */
  color?: string;
  /** Falcon, 2026-09-09 ("resize icon feature"): only meaningful for
   * 'icon' and 'custom' kinds -- a WORLD-space icon/image size
   * override, same convention as fontSize (multiplied by camera.zoom
   * at render time, FluxCanvas.tsx). Optional, defaults to
   * ANNOTATION_ICON_SIZE when absent. */
  iconSize?: number;
  /** Falcon, 2026-09-09 ("toggle icon badge (off by default)"): only
   * meaningful for 'icon' and 'custom' kinds -- whether to draw a
   * filled badge circle behind the glyph/image. Off by default (the
   * badge was removed as the fixed default for every icon earlier
   * this session); this brings it back as an explicit per-annotation
   * opt-in instead. */
  badge?: boolean;
  /** Only meaningful when badge is true -- the badge circle's fill
   * color. Optional, defaults to white when badge is on but this is
   * unset (matches the badge's original always-on look). */
  badgeColor?: string;
  /** What the annotation is attached to. 'board' (the default) keeps
   * `position` a point on the canvas that pans and zooms with the graph.
   * 'screen' makes `position` a 0..1 fraction of the export frame (the
   * whole view for the Window format), sized relative to that frame and
   * unaffected by the camera -- see screenCaption.ts. 'world' is what
   * older boards saved for 'board'; only 'screen' is ever tested for. */
  anchorMode?: AnchorMode;
  /** Screen mode: where it sat on the board, restored by switching back. */
  boardPosition?: Point;
  /** Screen mode: the alignment preset last applied; cleared by dragging. */
  screenPreset?: ScreenPreset;
  /** Screen mode, text only: wrap width as a share of the frame width. */
  maxWidthPct?: number;
  /** 'always' = on the board at every moment; 'timeline' = only during its
   * time window (textTiming.ts). Absent on older boards: see timingMode.
   * Start/end and scenes are kept while 'always', so switching back
   * restores them. */
  timing?: TimingMode;
  /** Independent start/end timeframe (Falcon: "lets try independent
   * start/end time" -- explicitly NOT tied to Camera Scenes playback
   * and NOT the sim tick clock, see overlayClock.ts) in SECONDS on
   * that dedicated overlay clock. Both optional and independent of
   * each other: undefined startTimeSec means "visible from the very
   * start", undefined endTimeSec means "visible forever, no end" --
   * an annotation with neither set (every annotation created before
   * this existed, and the default for a freshly-dropped one) is
   * always visible, exactly like today. */
  startTimeSec?: number;
  endTimeSec?: number;
  /** Scene-triggered text animation (2026-11): ids of the Camera Scenes
   * this text box follows. Its time window then comes from those scenes
   * and it animates in as each run of them starts (textTiming.ts).
   * Absent/empty = timed by its own start/end. Text and media frames. */
  sceneIds?: string[];
  animIn?: TextAnimKind;
  animDurationMs?: number;
  animDelayMs?: number;
  animExit?: TextAnimExit;
  /** Slide animation: the side it comes from; absent = the bottom. */
  animDir?: SlideFrom;
  /** Text only: show a live number from this node (its badge value, e.g. a
   * Counter's count or an Account's balance). `{value}` in `label` marks
   * where it goes; without it the number is the whole caption. */
  bindNodeId?: NodeId;
  /** Text only: how a bound number counts and pops (skin/numberAnimator.ts).
   * Absent = instant, no pop, exactly as before. */
  numberStyle?: NumberStyleConfig;
}

/** The annotation's timing, inferred for boards saved before `timing`
 * existed: anything with a time frame or scenes was timed. */
export function timingMode(a: Pick<Annotation, 'timing' | 'startTimeSec' | 'endTimeSec' | 'sceneIds'>): TimingMode {
  if (a.timing) return a.timing;
  return a.startTimeSec !== undefined || a.endTimeSec !== undefined || (a.sceneIds?.length ?? 0) > 0 ? 'timeline' : 'always';
}

/** A board saved with art that has since been removed opens with its stand-in. */
function withoutRemovedArt(a: Annotation): Annotation {
  const slots = a.reactive?.slots;
  if (a.customIconId === undefined && !slots) return a;
  return {
    ...a,
    ...(a.customIconId === undefined ? {} : { customIconId: currentCharacterId(a.customIconId) }),
    ...(slots ? { reactive: { ...a.reactive, slots: currentSlots(slots) } } : {}),
  };
}

/**
 * Mutated directly and read by FluxCanvas's render loop every frame —
 * same pattern as GraphModel/FloorLayout/SkinConfig/SketchLayer — so
 * adding, moving, or updating an annotation doesn't need to re-run
 * FluxCanvas's setup effect.
 */
export class AnnotationLayer {
  private annotations = new Map<string, Annotation>();
  private version = 0;

  /** Changes whenever anything is added, edited or removed. */
  getVersion(): number {
    return this.version;
  }

  add(annotation: Annotation): void {
    this.version++;
    this.annotations.set(annotation.id, withoutRemovedArt(annotation));
  }

  remove(id: string): void {
    this.version++;
    this.annotations.delete(id);
  }

  get(id: string): Annotation | undefined {
    return this.annotations.get(id);
  }

  getAll(): Annotation[] {
    return [...this.annotations.values()];
  }

  /** Merges `patch` into an existing annotation — a no-op if `id`
   * isn't present. Used to move one (position) and to edit its label,
   * without needing to reconstruct the whole object at every call
   * site (same convention as SketchLayer.update). */
  update(id: string, patch: Partial<Annotation>): void {
    const existing = this.annotations.get(id);
    if (!existing) return;
    this.version++;
    this.annotations.set(id, { ...existing, ...patch });
  }
}
