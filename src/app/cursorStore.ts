/** The canvas cursor position, kept outside App's React state so moving
 * the mouse re-renders only the readout that shows it. */
import type { Point } from '../floor/bezier';

export class CursorStore {
  private text = 'X: —  Y: —';
  private listeners = new Set<() => void>();

  readonly set = (point: Point | null): void => {
    const next = point ? `X: ${Math.round(point.x)}  Y: ${Math.round(point.y)}` : 'X: —  Y: —';
    if (next === this.text) return;
    this.text = next;
    this.listeners.forEach((l) => l());
  };

  readonly getText = (): string => this.text;

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
}

/** Where the camera is, for the status bar: its zoom as it will look in the
 * video (100% = a node 44 px wide at 1080p) and the point it looks at. */
export class ViewStore {
  private text = '';
  private listeners = new Set<() => void>();

  readonly set = (view: { x: number; y: number; zoom: number; soundLevel?: number }): void => {
    const heard = view.soundLevel === undefined ? '' : `  ·  Node heard ${Math.round(view.soundLevel * 100)}%`;
    const next = `Zoom ${Math.round(view.zoom * 100)}%  ·  View ${Math.round(view.x)}, ${Math.round(view.y)}${heard}`;
    if (next === this.text) return;
    this.text = next;
    this.listeners.forEach((l) => l());
  };

  readonly getText = (): string => this.text;

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
}
