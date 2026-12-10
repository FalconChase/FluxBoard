/**
 * Where a recording's data goes while it is being made. In the desktop
 * app each piece is written to a file in `<app data>/recordings` as it
 * arrives, so a long take is never held in memory (saving a 12-minute
 * one from memory crashed the app, 2026-12-08). Saving then MOVES that
 * file to the chosen place. If no file can be opened (or outside the
 * desktop app) the pieces are kept in memory, as before.
 */
export const RECORDINGS_DIR = 'recordings';

export type VideoExt = 'mp4' | 'webm';

/** The few file operations used here; paths without a `to` are inside app data. */
export interface SpoolFiles {
  create: (path: string) => Promise<{ write: (data: Uint8Array) => Promise<number>; close: () => Promise<void> }>;
  /** Asks where to save; null when cancelled. */
  ask: (fileName: string, ext: VideoExt) => Promise<string | null>;
  move: (from: string, to: string) => Promise<void>;
  copy: (from: string, to: string) => Promise<void>;
  remove: (path: string) => Promise<void>;
}

export interface SaveOutcome {
  /** Where the video was saved. */
  saved?: string;
  /** Set when saving failed: the video is still in this file. */
  kept?: string;
  /** The disk stopped accepting data part-way; the video ends early. */
  cutShort?: boolean;
}

export interface FinishedTake {
  size: number;
  /** Asks where to put the video. Neither path set = the user cancelled. */
  save: (name: string) => Promise<SaveOutcome>;
}

export interface RecordingSpool {
  write: (chunk: Blob) => void;
  /** Call once, after the last write. */
  finish: () => Promise<FinishedTake>;
}

const safeName = (name: string): string => name.replace(/[\\/:*?"<>|]+/g, '_').trim() || 'fluxboard';

export function diskSpool(
  files: SpoolFiles,
  name: string,
  ext: VideoExt,
  /** Used when the file cannot be opened. */
  fallback: RecordingSpool,
  now: Date = new Date(),
): RecordingSpool {
  const stamp = now.toISOString().slice(0, 19).replace(/[:T]/g, '-');
  const temp = `${RECORDINGS_DIR}/${safeName(name)} ${stamp}.${ext}`;
  const opened = files.create(temp).catch((err: unknown) => {
    console.warn('FluxBoard: cannot record to a file, keeping the video in memory', err);
    return undefined;
  });
  let queue: Promise<void> = Promise.resolve();
  let size = 0;
  let failed = false;

  return {
    write(chunk) {
      queue = queue.then(async () => {
        const file = await opened;
        if (!file) return fallback.write(chunk);
        if (failed) return;
        try {
          const data = new Uint8Array(await chunk.arrayBuffer());
          let at = 0;
          while (at < data.length) {
            const wrote = await file.write(data.subarray(at));
            if (wrote <= 0) throw new Error('nothing was written');
            at += wrote;
            size += wrote;
          }
        } catch (err) {
          failed = true;
          console.error('FluxBoard: writing the recording failed', err);
        }
      });
    },
    async finish() {
      await queue;
      const file = await opened;
      if (!file) return fallback.finish();
      await file.close().catch(() => undefined);
      const discard = () => files.remove(temp).catch(() => undefined);
      if (size === 0) await discard();
      return {
        size,
        async save(saveAs) {
          const cutShort = failed;
          try {
            const to = await files.ask(`${safeName(saveAs)}.${ext}`, ext);
            if (!to) {
              await discard();
              return {};
            }
            try {
              await files.move(temp, to);
            } catch {
              // Another drive: a move cannot cross it, a copy can.
              await files.copy(temp, to);
              await discard();
            }
            return { saved: to, cutShort };
          } catch (err) {
            console.error('FluxBoard: saving the recording failed', err);
            return { kept: temp, cutShort };
          }
        },
      };
    },
  };
}

/** The desktop app's file operations. */
export function tauriSpoolFiles(): SpoolFiles {
  const load = () => import('@tauri-apps/plugin-fs');
  return {
    async create(path) {
      const fs = await load();
      const baseDir = fs.BaseDirectory.AppData;
      await fs.mkdir(RECORDINGS_DIR, { baseDir, recursive: true });
      return fs.open(path, { write: true, create: true, truncate: true, baseDir });
    },
    async ask(fileName, ext) {
      const dialog = await import('@tauri-apps/plugin-dialog');
      return dialog.save({ defaultPath: fileName, filters: [{ name: ext === 'mp4' ? 'MP4 video' : 'WebM video', extensions: [ext] }] });
    },
    async move(from, to) {
      const fs = await load();
      await fs.rename(from, to, { oldPathBaseDir: fs.BaseDirectory.AppData });
    },
    async copy(from, to) {
      const fs = await load();
      await fs.copyFile(from, to, { fromPathBaseDir: fs.BaseDirectory.AppData });
    },
    async remove(path) {
      const fs = await load();
      await fs.remove(path, { baseDir: fs.BaseDirectory.AppData });
    },
  };
}
