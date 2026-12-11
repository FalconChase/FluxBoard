import { describe, expect, it } from 'vitest';
import { diskSpool, type RecordingSpool, type SpoolFiles } from '../recordingSpool';

function fakeFiles(over: Partial<SpoolFiles> = {}) {
  const disk = new Map<string, number[]>();
  const files: SpoolFiles = {
    async create(path) {
      const bytes: number[] = [];
      disk.set(path, bytes);
      return {
        // Short writes, as a real file handle may do.
        write: async (data) => {
          const n = Math.min(2, data.length);
          bytes.push(...data.subarray(0, n));
          return n;
        },
        close: async () => {},
      };
    },
    ask: async () => 'D:/out.mp4',
    move: async (from, to) => {
      disk.set(to, disk.get(from)!);
      disk.delete(from);
    },
    copy: async (from, to) => void disk.set(to, disk.get(from)!),
    remove: async (path) => void disk.delete(path),
    ...over,
  };
  return { disk, files };
}

const noFallback: RecordingSpool = {
  write: () => {
    throw new Error('memory must not be used');
  },
  finish: () => {
    throw new Error('memory must not be used');
  },
};
const piece = (...bytes: number[]) => new Blob([new Uint8Array(bytes)]);
const NOW = new Date('2026-12-08T10:20:30Z');
const TEMP = 'recordings/My_ video 2026-12-08-10-20-30.mp4';

async function record(files: SpoolFiles, fallback = noFallback) {
  const spool = diskSpool(files, 'My: video', 'mp4', fallback, NOW);
  spool.write(piece(1, 2, 3, 4, 5));
  spool.write(piece(6, 7));
  return spool.finish();
}

describe('diskSpool', () => {
  it('writes the pieces in order to a file and moves it where asked', async () => {
    const { disk, files } = fakeFiles();
    const take = await record(files);
    expect(take.size).toBe(7);
    expect(disk.get(TEMP)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(await take.save('My video')).toEqual({ saved: 'D:/out.mp4', cutShort: false });
    expect([...disk.keys()]).toEqual(['D:/out.mp4']);
  });

  it('copies when the file cannot be moved (another drive)', async () => {
    const { disk, files } = fakeFiles({ move: () => Promise.reject(new Error('cross-device')) });
    expect((await (await record(files)).save('x')).saved).toBe('D:/out.mp4');
    expect([...disk.keys()]).toEqual(['D:/out.mp4']);
  });

  it('deletes the file when saving is cancelled', async () => {
    const { disk, files } = fakeFiles({ ask: async () => null });
    expect(await (await record(files)).save('x')).toEqual({});
    expect(disk.size).toBe(0);
  });

  it('keeps the file when saving fails', async () => {
    const no = () => Promise.reject(new Error('denied'));
    const { disk, files } = fakeFiles({ move: no, copy: no });
    expect((await (await record(files)).save('x')).kept).toBe(TEMP);
    expect(disk.get(TEMP)).toHaveLength(7);
  });

  it('reports a video cut short by a failed write', async () => {
    const { files } = fakeFiles();
    const create = files.create;
    files.create = async (path) => {
      const file = await create(path);
      let calls = 0;
      return { ...file, write: (data) => (++calls > 3 ? Promise.reject(new Error('disk full')) : file.write(data)) };
    };
    const take = await record(files);
    expect(take.size).toBe(5);
    expect((await take.save('x')).cutShort).toBe(true);
  });

  it('falls back to memory when no file can be opened', async () => {
    const kept: Blob[] = [];
    const memory: RecordingSpool = {
      write: (c) => void kept.push(c),
      finish: async () => ({ size: 99, save: async () => ({}) }),
    };
    const { files } = fakeFiles({ create: () => Promise.reject(new Error('no access')) });
    expect((await record(files, memory)).size).toBe(99);
    expect(kept).toHaveLength(2);
  });
});
