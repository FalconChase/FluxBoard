import { describe, expect, it } from 'vitest';
import { GraphModel } from '../../core/GraphModel';
import { SimEngine } from '../../core/SimEngine';
import { FloorLayout } from '../../floor/floorLayout';
import { GroupRegistry } from '../../skin/GroupRegistry';
import { ObjectRegistry } from '../../skin/ObjectRegistry';
import { SkinConfig } from '../../skin/SkinConfig';
import { AnnotationLayer } from '../annotationLayer';
import { builtinTemplates } from '../builtinTemplates';
import { annotationDisplay, hiddenWhileEditing } from '../textTiming';
import { cameraSceneTimings } from '../cameraScenes';
import { makeBlankProjectData, parseFbdText, populateState, type SavedFile } from '../persistence';
import { SketchLayer } from '../sketchLayer';
import { aspectLabel, cloneFromTemplate, detectStyle, parseTemplateText, styleOf, templateData, templateFileText, type TemplateInfo } from '../templates';
import { progressHistory } from '../../core/nodes/progress';

const board = (extra: Partial<SavedFile> = {}): SavedFile => ({ ...makeBlankProjectData({ gridSpacing: 8, tickIntervalMs: 400 }), ...extra });
const info: TemplateInfo = { description: 'd', format: 'short', thumbnail: 'data:image/jpeg;base64,AA', createdAt: 5 };

function load(saved: SavedFile) {
  const graph = new GraphModel();
  const layout = new FloorLayout();
  const annotations = new AnnotationLayer();
  populateState(saved, graph, layout, new SkinConfig(), new SketchLayer(), annotations, new ObjectRegistry(), new GroupRegistry());
  return { graph, layout, annotations };
}

describe('template data', () => {
  it('drops simulation progress and guide audio that cannot be loaded again', () => {
    const saved = board({
      simState: {} as SavedFile['simState'],
      guideClips: [
        { name: 'here', path: 'C:/a.mp3', startSec: 0 },
        { name: 'gone', path: 'C:/b.mp3', startSec: 2 },
        { name: 'browser pick', startSec: 4 },
      ],
    });
    const data = templateData(saved, new Set(['C:/a.mp3']));
    expect(data.simState).toBeUndefined();
    expect(data.audioAssets?.map((a) => a.name)).toEqual(['here']);
    expect(data.audioClips).toHaveLength(1);
    expect(data.guideClips).toBeUndefined();
    expect(templateData(data, new Set(['C:/a.mp3']))).toEqual(data);
    expect(templateData(saved, new Set()).audioClips).toBeUndefined();
  });
  it('gives each new project its own copy at Day 1', () => {
    const saved = board({ annotations: [{ id: 'a', position: { x: 1, y: 2 }, kind: 'text' }], simState: {} as SavedFile['simState'] });
    const clone = cloneFromTemplate(saved);
    clone.annotations![0]!.position.x = 99;
    expect(saved.annotations![0]!.position.x).toBe(1);
    expect(clone.simState).toBeUndefined();
  });
});

describe('template files', () => {
  it('are ordinary .fbd files with the picker details alongside', () => {
    const text = templateFileText('Mine', info, board());
    expect(parseFbdText(text, 'x')?.name).toBe('Mine');
    expect(parseTemplateText(text, 't1')).toMatchObject({ id: 't1', name: 'Mine', builtin: false, info });
  });
  it('rejects other files and repairs odd details', () => {
    expect(parseTemplateText('not json', 't')).toBeUndefined();
    expect(parseTemplateText(JSON.stringify({ format: 'fluxboard-project', name: 'p', saved: board() }), 't')).toBeUndefined();
    const odd = templateFileText('p', { ...info, format: 'square' as TemplateInfo['format'], thumbnail: 'https://example.com/x.png' }, board());
    expect(parseTemplateText(odd, 't')?.info).toMatchObject({ format: 'window', thumbnail: '' });
  });
  it('labels the shape', () => {
    expect([aspectLabel('short'), aspectLabel('youtube'), aspectLabel('window')]).toEqual(['9:16', '16:9', 'Window']);
  });
});

describe('built-in templates', () => {
  it('load into the stores, with a preview each', () => {
    const all = builtinTemplates();
    expect(all.map((t) => aspectLabel(t.info.format))).toEqual(['9:16', '16:9', '9:16', '16:9', '16:9', '16:9', '16:9']);
    for (const t of all) {
      const { graph, layout, annotations } = load(cloneFromTemplate(t.saved));
      expect(graph.getAllNodes().length).toBe(t.saved.nodes.length);
      expect(graph.getAllEdges().every((e) => layout.getEdgeAnchors(e.id))).toBe(true);
      expect(annotations.getAll().length).toBeGreaterThan(0);
      expect(t.info.thumbnail).toMatch(/^data:image\/svg\+xml,/);
    }
  });
  it('split the paycheck 50 / 30 / 20', () => {
    const { graph } = load(builtinTemplates()[0]!.saved);
    const engine = new SimEngine(graph);
    for (let i = 0; i < 25; i++) engine.tick(0.4);
    const balances = ['needs', 'wants', 'savings'].map((id) => engine.getNodeState(id)?.balance);
    expect(balances).toEqual([200_000, 120_000, 80_000]);
  });
  it('play the margin call inside its scene, with the loan repaid', () => {
    const template = builtinTemplates().find((t) => t.id === 'builtin-margin')!;
    const { graph, layout, annotations } = load(cloneFromTemplate(template.saved));
    expect(graph.inputEdges('desk').map((e) => e.source)).toHaveLength(5);
    expect(graph.getAllEdges().every((e) => layout.getEdgeRouteKind(e.id) === 'pcb')).toBe(true);
    const scenes = cameraSceneTimings(template.saved.cameraScenes!);
    expect(scenes.map((s) => [s.startSec, s.endSec])).toEqual([[0, 9], [9, 18], [18, 28], [28, 42]]);
    const captions = annotations.getAll().filter((a) => a.anchorMode === 'screen' && a.timing === 'timeline');
    expect(captions).toHaveLength(4);
    // One at a time, while editing as well as playing.
    for (const sec of [0, 5, 12, 20, 35]) {
      expect(captions.filter((a) => !hiddenWhileEditing(a, [], sec, false) && annotationDisplay(a, [], sec, false))).toHaveLength(1);
    }

    const engine = new SimEngine(graph);
    const secondsPerTick = template.saved.settings.tickIntervalMs / 1000;
    const at: Record<string, number> = {};
    for (let tick = 1; tick <= 110; tick++) {
      engine.tick(1);
      const levered = engine.getNodeState('levered')!;
      const stage = (levered.liquidation as { stage: string } | undefined)?.stage;
      if (stage) at[stage] ??= tick * secondsPerTick;
      if ((levered.shares as number | undefined) ?? 0) at.bought ??= tick * secondsPerTick;
    }
    expect(at.bought).toBeGreaterThan(scenes[1]!.startSec);
    expect(at.bought).toBeLessThan(scenes[1]!.endSec);
    expect(at.selling).toBeGreaterThan(scenes[3]!.startSec);
    expect(at.closed).toBeLessThan(scenes[3]!.endSec - 3);
    expect(engine.getNodeState('levered')!.liquidation).toMatchObject({ shortfall: 0 });
  });
});

describe('template styles', () => {
  it('put every built-in on the shelf its contents show, with each shelf stocked', () => {
    const all = builtinTemplates();
    for (const t of all) expect(t.info.style).toBe(detectStyle(t.saved));
    expect(all.map(styleOf)).toEqual(['classic', 'classic', 'classic', 'classic', 'game', 'charts', 'combo']);
  });
  it('sort old and saved templates by what is on the board', () => {
    const text = templateFileText('Old', info, builtinTemplates()[5]!.saved);
    expect(parseTemplateText(text, 't')?.info.style).toBe('charts');
    const picked = templateFileText('Mine', { ...info, style: 'game' }, board());
    expect(parseTemplateText(picked, 't')?.info.style).toBe('game');
    expect(parseTemplateText(templateFileText('Bad', { ...info, style: 'x' as TemplateInfo['style'] }, board()), 't')?.info.style).toBe('classic');
  });
});

describe('chart templates', () => {
  it('Business Books records cash, costs and sales through its Collector', () => {
    const t = builtinTemplates().find((x) => x.id === 'builtin-books')!;
    const { graph } = load(cloneFromTemplate(t.saved));
    const engine = new SimEngine(graph);
    for (let i = 0; i < 40; i++) engine.tick(1);
    const history = progressHistory(engine.getNodeState('graph')!);
    expect(history.days.length).toBeGreaterThan(1);
    for (const port of ['p1', 'p2', 'p3']) expect(history.series[port]?.some((v) => (v ?? 0) > 0)).toBe(true);
    expect(engine.getNodeState('cash')!.balance).toBeGreaterThan(engine.getNodeState('costs')!.balance as number);
  });
  it('SkyCity + Live Books keeps paying the city while the treasury grows', () => {
    const t = builtinTemplates().find((x) => x.id === 'builtin-citybooks')!;
    const { graph } = load(cloneFromTemplate(t.saved));
    const engine = new SimEngine(graph);
    for (let i = 0; i < 60; i++) engine.tick(1);
    expect(engine.getNodeState('treasury')!.balance).toBeGreaterThan(0);
    const history = progressHistory(engine.getNodeState('graph')!);
    expect(history.series.p1?.some((v) => (v ?? 0) > 0)).toBe(true);
  });
});
