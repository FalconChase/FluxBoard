import { useEffect, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { cueActionInfo } from '../core/cues';
import { hexWithAlpha } from '../skin/canvasUtil';
import type { OverlayClock } from './overlayClock';
import { theme } from './theme';
import { snapCueSec, type CueTarget, type TimelineCue } from './timelineCues';

/** The Timeline's Cues / Actions row: one diamond-and-pill marker per cue, its
 * diamond sitting on the cue's time. */
const LANE_HEIGHT = 20;
const LANE_GAP = 2;
const MIN_HEIGHT = 28;
const DIAMOND = 11;
const DRAG_PX = 3;
const CUE_COLOR = '#a78bfa';

/** Wide enough for the label, for stacking overlapping markers in lanes. */
const markerWidth = (label: string): number => 24 + label.length * 5.6;

export function layoutCues(cues: readonly TimelineCue[], targets: readonly CueTarget[], pxPerSec: number) {
  const laneEnds: number[] = [];
  const markers = cues.map((cue) => {
    const target = targets.find((t) => t.key === cue.target);
    const short = cueActionInfo(cue.action, target?.kinds).short;
    const label = cue.value === undefined ? short : `${short} ${cue.value}`;
    const left = cue.atSec * pxPerSec - DIAMOND / 2;
    let lane = laneEnds.findIndex((end) => end <= left);
    if (lane < 0) lane = laneEnds.length;
    laneEnds[lane] = left + markerWidth(label) + 3;
    return { cue, target, label, left, lane };
  });
  return { markers, height: Math.max(MIN_HEIGHT, 4 + laneEnds.length * (LANE_HEIGHT + LANE_GAP)) };
}

export function CueTrack({
  layout,
  overlayClock,
  pxPerSec,
  selectedId,
  snapPoints,
  onSelect,
  onMove,
}: {
  layout: ReturnType<typeof layoutCues>;
  overlayClock: OverlayClock;
  pxPerSec: number;
  selectedId: string | null;
  snapPoints: () => number[];
  onSelect: (id: string) => void;
  onMove: (id: string, sec: number) => void;
}) {
  // Which markers the playhead has passed.
  const [passed, setPassed] = useState('');
  const { markers } = layout;
  useEffect(() => {
    let raf = requestAnimationFrame(function loop() {
      const sec = overlayClock.getElapsedSec();
      const started = overlayClock.isPlaying() || sec > 0;
      setPassed(markers.filter((m) => started && m.cue.atSec <= sec + 1e-6).map((m) => m.cue.id).join(' '));
      raf = requestAnimationFrame(loop);
    });
    return () => cancelAnimationFrame(raf);
  }, [overlayClock, markers]);
  const fired = new Set(passed.split(' '));

  function startDrag(e: ReactPointerEvent<HTMLDivElement>, cue: TimelineCue): void {
    e.stopPropagation();
    e.preventDefault();
    onSelect(cue.id);
    const originX = e.clientX;
    const points = snapPoints();
    let dragging = false;
    function onPointerMove(ev: PointerEvent) {
      const delta = ev.clientX - originX;
      if (!dragging && Math.abs(delta) < DRAG_PX) return;
      dragging = true;
      onMove(cue.id, snapCueSec(cue.atSec + delta / pxPerSec, points, 7 / pxPerSec));
    }
    function onUp() {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    }
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
  }

  return (
    <div style={{ position: 'relative', height: layout.height, borderBottom: `1px solid ${theme.borderSoft}` }}>
      {markers.length === 0 && (
        <div style={{ position: 'absolute', left: 8, top: 0, bottom: 0, display: 'flex', alignItems: 'center', fontSize: 10, color: theme.text3 }}>
          No cues. Move the playhead and use “+ Add Cue at Playhead”.
        </div>
      )}
      {markers.map(({ cue, target, label, left, lane }) => {
        const on = fired.has(cue.id);
        const selected = cue.id === selectedId;
        const color = target ? CUE_COLOR : theme.danger;
        return (
          <div
            key={cue.id}
            data-cue={cue.id}
            data-fired={on}
            onPointerDown={(e) => startDrag(e, cue)}
            title={`${cue.atSec}s — ${target ? `${target.name}: ${cueActionInfo(cue.action, target.kinds).label}` : 'its object is no longer on the board'}${on ? ' (passed)' : ''}. Drag to move.`}
            style={{ position: 'absolute', left, top: 3 + lane * (LANE_HEIGHT + LANE_GAP), height: LANE_HEIGHT, display: 'flex', alignItems: 'center', cursor: 'grab', userSelect: 'none', touchAction: 'none' }}
          >
            <span style={{ width: DIAMOND - 3, height: DIAMOND - 3, margin: 1.5, transform: 'rotate(45deg)', background: on ? color : theme.bgPanel, border: `1.5px solid ${color}`, boxSizing: 'border-box', zIndex: 1 }} />
            <span
              style={{
                marginLeft: 2,
                padding: '0 6px',
                borderRadius: 9,
                fontSize: 9,
                fontWeight: 700,
                lineHeight: '16px',
                whiteSpace: 'nowrap',
                color: theme.text1,
                background: hexWithAlpha(color, on ? 0.5 : 0.16),
                border: `${selected ? 2 : 1}px solid ${selected ? theme.accentStrong : color}`,
              }}
            >
              {label}
            </span>
          </div>
        );
      })}
    </div>
  );
}
