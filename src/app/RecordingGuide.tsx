import { useEffect, useRef, useState } from 'react';
import { videoFormatRatio, VIDEO_FORMATS, type VideoFormat } from './videoExport';

/**
 * Frame guide for Export video (Falcon, 2026-10-24): an HTML overlay
 * (NOT drawn on the canvas, so it never ends up in the recording) that
 * dims everything outside the centered area a Short/YouTube export will
 * actually capture. Matches videoExport.centeredCrop exactly.
 */
export function RecordingGuide({ format, preview = false }: { format: VideoFormat; preview?: boolean }) {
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
        </div>
      )}
    </div>
  );
}
