import { useEffect, useRef, useState } from 'react';
import { videoFormatRatio, VIDEO_FORMATS, type VideoFormat } from './videoExport';

/** Where captions and platform UI take over, in export pixels. */
export const SAFE_ZONES = {
  youtube: { frame: { w: 1920, h: 1080 }, y: 860 },
  short: { frame: { w: 1080, h: 1920 }, y: 1440, x: 920 },
} as const;

const SAFE_KEY = 'fluxboard.safeZones';
const readSafe = (): boolean => {
  try {
    return localStorage.getItem(SAFE_KEY) === '1';
  } catch {
    return false;
  }
};

/**
 * Frame guide for Export video (Falcon, 2026-10-24): an HTML overlay
 * (NOT drawn on the canvas, so it never ends up in the recording) that
 * dims everything outside the centered area a Short/YouTube export will
 * actually capture. Matches videoExport.centeredCrop exactly.
 */
export function RecordingGuide({ format, preview = false }: { format: VideoFormat; preview?: boolean }) {
  const [safe, setSafe] = useState(readSafe);
  const toggleSafe = (): void => {
    setSafe((on) => {
      try {
        localStorage.setItem(SAFE_KEY, on ? '0' : '1');
      } catch {
        /* a private window: the toggle just does not stick */
      }
      return !on;
    });
  };
  const rootRef = useRef<HTMLDivElement | null>(null);
  const [size, setSize] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    const update = (): void => setSize({ w: el.clientWidth, h: el.clientHeight });
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const ratio = videoFormatRatio(format);
  let box: { w: number; h: number } | null = null;
  if (ratio && size.w > 0 && size.h > 0) {
    const w = Math.min(size.w, size.h * ratio);
    box = { w, h: w / ratio };
  }
  const zone = format === 'youtube' || format === 'short' ? SAFE_ZONES[format] : undefined;
  const line = { position: 'absolute', borderColor: 'rgba(255, 90, 90, 0.95)', borderStyle: 'dashed', borderWidth: 0 } as const;
  const tag = { position: 'absolute', fontSize: 10, fontWeight: 700, color: '#ff8a8a', textShadow: '0 1px 2px rgba(0,0,0,0.8)' } as const;
  return (
    <div ref={rootRef} style={{ position: 'absolute', inset: 0, overflow: 'hidden', pointerEvents: 'none' }}>
      {box && (
        <div
          style={{
            position: 'absolute',
            left: (size.w - box.w) / 2,
            top: (size.h - box.h) / 2,
            width: box.w,
            height: box.h,
            // Preview blacks out everything a recording would not capture.
            boxShadow: `0 0 0 9999px ${preview ? '#000' : 'rgba(0, 0, 0, 0.45)'}`,
            outline: preview ? 'none' : '2px dashed rgba(255, 255, 255, 0.85)',
            outlineOffset: -2,
          }}
        >
          <span
            style={{
              position: 'absolute',
              top: 6,
              left: 8,
              fontSize: 11,
              fontWeight: 700,
              color: '#fff',
              textShadow: '0 1px 2px rgba(0,0,0,0.7)',
              display: preview ? 'none' : undefined,
            }}
          >
            {VIDEO_FORMATS[format].label}
          </span>
          {safe && zone && !preview && (
            <>
              <div data-testid="safe-zone-y" style={{ ...line, left: 0, right: 0, top: (box.h * zone.y) / zone.frame.h, borderTopWidth: 2 }} />
              <span style={{ ...tag, left: 8, top: (box.h * zone.y) / zone.frame.h + 3 }}>Caption / UI zone · y {zone.y}</span>
              {'x' in zone && (
                <>
                  <div data-testid="safe-zone-x" style={{ ...line, top: 0, bottom: 0, left: (box.w * zone.x) / zone.frame.w, borderLeftWidth: 2 }} />
                  <span style={{ ...tag, top: 22, left: (box.w * zone.x) / zone.frame.w + 4 }}>x {zone.x}</span>
                </>
              )}
            </>
          )}
        </div>
      )}
      {zone && !preview && (
        <label style={{ position: 'absolute', right: 8, bottom: 8, pointerEvents: 'auto', fontSize: 11, color: '#fff', background: 'rgba(0,0,0,0.6)', padding: '3px 8px', borderRadius: 4, cursor: 'pointer', display: 'flex', gap: 5, alignItems: 'center' }}>
          <input type="checkbox" checked={safe} onChange={toggleSafe} /> Safe Zones
        </label>
      )}
    </div>
  );
}
