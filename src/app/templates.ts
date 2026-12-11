/**
 * Project templates: a board saved as a reusable starter. Each custom one is
 * a `.fbd` file in the app's own `templates` folder, with the picker's
 * details (description, thumbnail, format, view) alongside the project data.
 * Opening a template only ever reads it and works on a copy.
 */
import { readAudioTrack } from './audioClips';
import { deleteTemplateFile, fbdText, listTemplateFiles, parseFbdText, writeTemplateFile, type SavedFile } from './persistence';
import { VIDEO_FORMATS, type VideoFormat } from './videoExport';

/** The camera a template opens on, with the canvas size it was framed at. */
export interface TemplateCamera {
  x: number;
  y: number;
  zoom: number;
  viewW: number;
  viewH: number;
}

export interface TemplateInfo {
  description: string;
  format: VideoFormat;
  /** Data URL of a small picture of the export frame. */
  thumbnail: string;
  createdAt: number;
  camera?: TemplateCamera;
}

export interface Template {
  id: string;
  name: string;
  builtin: boolean;
  info: TemplateInfo;
  saved: SavedFile;
}

export function aspectLabel(format: VideoFormat): string {
  return format === 'short' ? '9:16' : format === 'youtube' ? '16:9' : 'Window';
}

const copy = (saved: SavedFile): SavedFile => JSON.parse(JSON.stringify(saved)) as SavedFile;

/** The board as a template keeps it: no simulation progress, and only guide
 * audio that can really be loaded again (`readyPaths`: files that are there
 * now). */
export function templateData(saved: SavedFile, readyPaths: ReadonlySet<string>): SavedFile {
  const { simState: _sim, guideAudio: _first, guideClips: _blocks, audioAssets: _assets, audioClips: _clips, ...board } = copy(saved);
  const track = readAudioTrack(copy(saved));
  const audioAssets = track.audioAssets.filter((a) => a.path !== undefined && readyPaths.has(a.path));
  const ids = new Set(audioAssets.map((a) => a.id));
  const audioClips = track.audioClips.filter((c) => ids.has(c.assetId));
  return audioClips.length > 0 ? { ...board, audioAssets, audioClips } : board;
}

/** A new project's data from a template: its own copy, starting at Day 1. */
export function cloneFromTemplate(saved: SavedFile): SavedFile {
  const { simState: _sim, ...board } = copy(saved);
  return board;
}

export function templateFileText(name: string, info: TemplateInfo, saved: SavedFile): string {
  return fbdText(name, saved, { template: info });
}

/** Undefined for anything that isn't a readable template. */
export function parseTemplateText(text: string, id: string): Template | undefined {
  const project = parseFbdText(text, 'Template');
  if (!project) return undefined;
  const info = (JSON.parse(text) as { template?: Partial<TemplateInfo> }).template;
  if (!info) return undefined;
  return {
    id,
    name: project.name,
    builtin: false,
    saved: project.saved,
    info: {
      description: typeof info.description === 'string' ? info.description : '',
      format: info.format !== undefined && info.format in VIDEO_FORMATS ? info.format : 'window',
      thumbnail: typeof info.thumbnail === 'string' && info.thumbnail.startsWith('data:image/') ? info.thumbnail : '',
      createdAt: typeof info.createdAt === 'number' ? info.createdAt : 0,
      ...(info.camera ? { camera: info.camera } : {}),
    },
  };
}

/** The saved custom templates, newest first. */
export async function loadTemplates(): Promise<Template[]> {
  const files = await listTemplateFiles();
  return files
    .map((f) => parseTemplateText(f.text, f.id))
    .filter((t): t is Template => t !== undefined)
    .sort((a, b) => b.info.createdAt - a.info.createdAt);
}

/** Resolves false if it could not be written. */
export function saveTemplate(name: string, info: TemplateInfo, saved: SavedFile): Promise<boolean> {
  const id = `t${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
  return writeTemplateFile(id, templateFileText(name, info, saved));
}

export const deleteTemplate = (id: string): Promise<boolean> => deleteTemplateFile(id);
