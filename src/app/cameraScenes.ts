/**
 * Camera Scenes (2026-09-15 — Falcon: "its just managing the camera
 * only first like camera position and zoom ... in the manage tab
 * there will be scenes which will contain the exact zoom and
 * positioning only ... when i click multiple scenes i will just get
 * navigated to that exact view regardless of the changes"): a named
 * snapshot of the camera's x/y/zoom. This is deliberately the first,
 * smallest slice of the larger camera-path idea flagged in the build
 * log's "Next up" backlog (the "longer-term keyframeable-camera
 * 'final phase' idea"), scoped down to exactly what Falcon asked for
 * this round rather than built as a scaffold for that bigger feature.
 * If a keyframe timeline/playback/export feature happens later, it's
 * free to reuse this same shape as one KIND of keyframe (a static
 * "jump to this saved view" marker) rather than needing to replace it
 * — but nothing here assumes that future exists.
 *
 * Lives in `app/` alongside `selection.ts`/`sketchLayer.ts` — pure
 * UI/view-navigation state, no simulation meaning at all, the same
 * reasoning `GroupRegistry.ts`'s own doc comment gives for living
 * outside the Logic/Floor/Skin three-layer model (design doc §2).
 *
 * Kept as a plain data shape + a couple of pure helpers, not a class
 * like sketchLayer.ts/GroupRegistry.ts: unlike those, nothing here is
 * ever read from the hot per-frame canvas render loop (the smooth-
 * transition tween below is driven by FluxCanvas's OWN ref-held state,
 * not this file) — only ordinary React renders and the one-shot "jump"
 * action ever touch a `CameraScene` object itself — so plain React
 * state in App.tsx (`useState<CameraScene[]>`) is simpler and
 * sufficient; a mutable class + manual re-render plumbing would be
 * solving a problem this feature doesn't have.
 *
 * UI note (placement history, so a future session doesn't re-litigate
 * it): first shipped as a Ribbon MANAGE-tab group; moved to
 * PropertiesPanel's idle view per "i want the scenes reside at the
 * options panel" — except Falcon meant the LEFT rail (LeftPanel.tsx,
 * the one he's called "the options panel" since 2026-09-09's "i cant
 * scroll the options panel" / overflowRowStyle.ts's own doc comment),
 * not the right-docked PropertiesPanel. Final layout (2026-09-15,
 * second pass): MANAGE tab's ribbon group has a "Scenes" tile
 * (mirrors HOME's "More" tiles) that swaps LeftPanel into a
 * CameraScenesPanel list (same list/rename/delete shape as FileTab's
 * Projects list, including its window.prompt/window.confirm
 * convention — see FileTab.tsx's own doc comment for why a real modal
 * wasn't built for this either); clicking a scene there both jumps
 * the camera to it AND selects it, so PropertiesPanel's right side
 * shows that one scene's own properties (position, with an "Update
 * position" button that overwrites it from the CURRENT live camera —
 * not free-typed coordinates — plus the transition controls below).
 */
import { normalizeLayout, type LayoutSpan, type SceneLayout } from '../core/sceneLayout';

export interface CameraScene {
  id: string;
  name: string;
  x: number;
  y: number;
  zoom: number;
  /** Falcon, second pass (2026-09-15): "each scene will have the
   * animation kind of transition cause by default its so snappy and
   * quick but i want to have an option like smooth transition with
   * speed." 'instant' preserves the original first-pass behavior (a
   * straight assignment, no per-frame work at all) — 'smooth' hands
   * FluxCanvas's jumpToCamera an eased tween instead (see its own
   * doc comment). Always present (not optional) so nothing downstream
   * needs an `?? 'instant'` fallback scattered around; scenes loaded
   * from an older saved project (before this field existed) are
   * normalized to the 'instant' default by `normalizeCameraScenes`
   * below, once, at load time. */
  transitionKind: CameraSceneTransitionKind;
  /** Only meaningful when transitionKind === 'smooth' — kept present
   * (not optional) for the same "no scattered fallback" reason above.
   * A named speed rather than a raw millisecond number: Falcon asked
   * for "speed", not a duration dial, and a free-typed ms value has no
   * intuitive feel without previewing it anyway. */
  transitionSpeed: CameraSceneTransitionSpeed;
  /** Third pass (Falcon: "i will have to add a time delay feature on
   * the scene properties panel before the next scene to be played") --
   * only meaningful during Animate Scenes playback (App.tsx's
   * `playSceneAtIndex`): how long, after this scene's own transition
   * finishes, to hold before advancing to the next one. Milliseconds
   * for the same "no unit confusion downstream" reason x/y/zoom are
   * plain numbers; the Properties panel input converts to/from
   * seconds for typing. Always present, same backfill reasoning as
   * transitionKind/transitionSpeed above. */
  delayMs: number;
  /** Falcon, 2026-10-28 ("pag nagclick ako ng edit timeline nawawala na
   * ang exact na view"): the canvas pixel size (width/height) the scene
   * was saved at. Opening the bottom timeline shrinks the canvas, and
   * the same x/y/zoom then frames different world content; when these
   * are present, jumping to the scene rescales its zoom to the CURRENT
   * canvas size (see zoomForViewport) so the framing inside the export
   * frame looks the same, just smaller or larger. Optional, so scenes
   * saved before this existed apply exactly as before. */
  viewW?: number;
  viewH?: number;
  /** How the camera behaves while this scene is on. Absent = 'static'. */
  mode?: CameraSceneMode;
  glide?: Partial<GlideSettings>;
  focus?: Partial<FocusSettings>;
  follow?: Partial<FollowSettings>;
  /** What this scene moves, resizes or bends, over the resting board. */
  layout?: SceneLayout;
  /** true = no transition sound as this scene comes on. */
  muteTransition?: boolean;
}

/** static: ease to the saved view and hold. glide: drift or push in from it.
 * focus: frame chosen nodes. follow: ride along with a moving item. */
export type CameraSceneMode = 'static' | 'glide' | 'focus' | 'follow';

export const CAMERA_SCENE_MODES: { id: CameraSceneMode; label: string; short: string }[] = [
  { id: 'static', label: 'Static shot', short: 'Static' },
  { id: 'glide', label: 'Glide / slow push-in', short: 'Glide' },
  { id: 'focus', label: 'Focus / spotlight nodes', short: 'Focus' },
  { id: 'follow', label: 'Follow moving item', short: 'Follow' },
];

export interface GlideSettings {
  /** Zoom change over the scene, percent; 10 = ends 10% closer. */
  zoomPct: number;
  /** Camera drift over the scene, percent of the export frame. */
  panXPct: number;
  panYPct: number;
}

export interface FocusSettings {
  nodeIds: string[];
  /** Empty margin around the nodes, as a share of their size. */
  padding: number;
  maxZoom: number;
  /** Dims everything but the chosen nodes. */
  spotlight: boolean;
  /** 0..1 strength of that dimming. */
  dim: number;
}

export type FollowSmoothing = 'tight' | 'smooth' | 'loose';

export interface FollowSettings {
  /** The path to watch, the node whose outgoing paths to watch, or a graph
   * whose "now" playhead to ride along as its card grows. */
  source: { kind: 'edge' | 'node' | 'playhead'; id: string } | null;
  smoothing: FollowSmoothing;
  /** Keep riding after the first path: through nodes and onto what they send on. */
  rideOn: boolean;
}

export const GLIDE_LIMITS = { minZoomPct: -60, maxZoomPct: 150, maxPanPct: 200 } as const;
export const FOCUS_LIMITS = { minZoom: 0.4, maxZoom: 6 } as const;

const within = (v: unknown, min: number, max: number, fallback: number): number =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fallback;

export const sceneMode = (scene: CameraScene): CameraSceneMode => scene.mode ?? 'static';

/** What a glide starts on when someone picks it for a scene: a barely-there
 * single-axis push-in (about 1%), so the frame never visibly wiggles. Saved
 * scenes with no glide numbers keep the older 10% fallback below, so a board
 * made before this default existed renders exactly as it did. */
export const GLIDE_DEFAULTS: GlideSettings = { zoomPct: 1, panXPct: 0, panYPct: 0 };

/** One-click subtle moves for the Glide mode. */
export const GLIDE_PRESETS: readonly { id: string; label: string; glide: GlideSettings }[] = [
  { id: 'push-in', label: 'Subtle Push-In +1%', glide: { zoomPct: 1, panXPct: 0, panYPct: 0 } },
  { id: 'pull-back', label: 'Subtle Pull-Back -1%', glide: { zoomPct: -1, panXPct: 0, panYPct: 0 } },
];

export function glideSettings(scene: CameraScene): GlideSettings {
  const g = scene.glide ?? {};
  return {
    zoomPct: within(g.zoomPct, GLIDE_LIMITS.minZoomPct, GLIDE_LIMITS.maxZoomPct, 10),
    panXPct: within(g.panXPct, -GLIDE_LIMITS.maxPanPct, GLIDE_LIMITS.maxPanPct, 0),
    panYPct: within(g.panYPct, -GLIDE_LIMITS.maxPanPct, GLIDE_LIMITS.maxPanPct, 0),
  };
}

export function focusSettings(scene: CameraScene): FocusSettings {
  const f = scene.focus ?? {};
  return {
    nodeIds: f.nodeIds ?? [],
    padding: within(f.padding, 0, 2, 0.2),
    maxZoom: within(f.maxZoom, FOCUS_LIMITS.minZoom, FOCUS_LIMITS.maxZoom, 2),
    spotlight: f.spotlight === true,
    dim: within(f.dim, 0.1, 0.9, 0.55),
  };
}

export function followSettings(scene: CameraScene): FollowSettings {
  const f = scene.follow ?? {};
  return { source: f.source ?? null, smoothing: f.smoothing ?? 'smooth', rideOn: f.rideOn !== false };
}

export const sceneTransitionMs = (scene: CameraScene): number =>
  scene.transitionKind === 'smooth' ? CAMERA_SCENE_TRANSITION_DURATIONS_MS[scene.transitionSpeed] : 0;

/** Transition plus hold: how long the scene is on the timeline. */
export const sceneDurationSec = (scene: CameraScene): number => (sceneTransitionMs(scene) + scene.delayMs) / 1000;

export type CameraSceneTransitionKind = 'instant' | 'smooth';
export type CameraSceneTransitionSpeed = 'slow' | 'normal' | 'fast';

/** Duration each named speed maps to, for FluxCanvas's tween — an
 * ease-in-out curve (the same "Eased (ease-in-out)" pick Falcon made
 * back when we first scoped a bigger keyframeable-camera feature;
 * reused here now that a real transition exists, rather than
 * inventing a different curve for this smaller feature). */
export const CAMERA_SCENE_TRANSITION_DURATIONS_MS: Record<CameraSceneTransitionSpeed, number> = {
  slow: 900,
  normal: 500,
  fast: 250,
};

/** The one canvas dimension that decides how big the export frame is on
 * screen: a fixed-ratio format (Short 9:16, video 16:9) is a centered
 * crop of the canvas, so its on-screen width is min(width, height *
 * ratio); with no fixed ratio ("Match window") the whole canvas is the
 * frame and its height is used. Same crop math as
 * videoExport.centeredCrop. */
export function frameRefScale(width: number, height: number, ratio?: number): number {
  return ratio !== undefined ? Math.min(width, height * ratio) : height;
}

/** Zoom that frames the same world content inside the export frame
 * after the canvas changes size from `from` to `to`. Returns the input
 * zoom unchanged if either size is unusable. */
export function zoomForViewport(
  zoom: number,
  from: { w: number; h: number },
  to: { w: number; h: number },
  ratio?: number,
): number {
  const a = frameRefScale(from.w, from.h, ratio);
  const b = frameRefScale(to.w, to.h, ratio);
  if (!(a > 0) || !(b > 0)) return zoom;
  return (zoom * b) / a;
}

export const DEFAULT_CAMERA_SCENE_TRANSITION_KIND: CameraSceneTransitionKind = 'instant';
export const DEFAULT_CAMERA_SCENE_TRANSITION_SPEED: CameraSceneTransitionSpeed = 'normal';
/** One second felt like a reasonable "you can actually see this scene
 * before it moves on" default without being told otherwise. */
export const DEFAULT_CAMERA_SCENE_DELAY_MS = 1000;

/** Back-fills `transitionKind`/`transitionSpeed` on scenes saved by
 * the first pass (before either field existed) or read from any
 * external/partial source — the ONE place that assumption lives,
 * rather than an `?? 'instant'` at every read site. Called once, at
 * load time (App.tsx's project-open and project-switch paths), same
 * spot persistence.ts's own "no version bump" optional-field
 * convention expects a reader to backfill at. */
export function normalizeCameraScenes(scenes: CameraScene[] | undefined): CameraScene[] {
  if (!scenes) return [];
  return scenes.map(({ layout, ...s }) => ({
    ...s,
    ...(normalizeLayout(layout) ? { layout: normalizeLayout(layout) } : {}),
    transitionKind: s.transitionKind ?? DEFAULT_CAMERA_SCENE_TRANSITION_KIND,
    transitionSpeed: s.transitionSpeed ?? DEFAULT_CAMERA_SCENE_TRANSITION_SPEED,
    delayMs: s.delayMs ?? DEFAULT_CAMERA_SCENE_DELAY_MS,
  }));
}


/** Cumulative [startSec, endSec) of every scene in list order -- exactly the
 * pacing App.tsx's Animate Scenes chain plays (transition + hold per scene).
 * Shared by the Timeline panel's layout and by playback so the playhead,
 * the scene blocks and the running scenes can never disagree. */
export function cameraSceneTimings(scenes: CameraScene[]): { scene: CameraScene; startSec: number; endSec: number }[] {
  let cursor = 0;
  return scenes.map((scene) => {
    const startSec = cursor;
    const endSec = startSec + sceneDurationSec(scene);
    cursor = endSec;
    return { scene, startSec, endSec };
  });
}

/** When each scene change that is heard happens: every scene after the first,
 * unless it is muted. Scenes starting together sound once. */
export function transitionTimes(scenes: CameraScene[]): number[] {
  const times = cameraSceneTimings(scenes)
    .slice(1)
    .filter(({ scene }) => !scene.muteTransition)
    .map(({ startSec }) => startSec);
  return [...new Set(times)];
}

/** The scenes as the layout resolver reads them. */
export function layoutSpans(scenes: CameraScene[]): LayoutSpan[] {
  return cameraSceneTimings(scenes).map(({ scene, startSec, endSec }) => ({
    startSec,
    endSec,
    transitionSec: sceneTransitionMs(scene) / 1000,
    ...(scene.layout ? { layout: scene.layout } : {}),
  }));
}
