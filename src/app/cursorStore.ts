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
