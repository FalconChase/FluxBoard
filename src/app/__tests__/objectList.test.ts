import { describe, expect, it } from 'vitest';
import { GraphModel } from '../../core/GraphModel';
import { FloorLayout } from '../../floor/floorLayout';
import { CustomIconLibrary } from '../../skin/customIconLibrary';
import { SkinConfig } from '../../skin/SkinConfig';
import { AnnotationLayer } from '../annotationLayer';
import { filterObjects, listObjects, toggleObjectLock, type ObjectSources } from '../objectList';
import { SketchLayer } from '../sketchLayer';

function board(): ObjectSources {
  const graph = new GraphModel();
  const s: ObjectSources = { graph, floorLayout: new FloorLayout(), skinConfig: new SkinConfig(), annotationLayer: new AnnotationLayer(), sketchLayer: new SketchLayer(), customIconLibrary: new CustomIconLibrary() };
  graph.addNode({ id: 'a', kind: 'source', config: { title: 'PAYCHECK' } });
  graph.addNode({ id: 'b', kind: 'sink', config: {} });
  graph.addEdge({ id: 'e1', source: 'a', sourcePort: 0, target: 'b', targetPort: 0, flowRate: 1, active: true });
  s.floorLayout.setNodePosition('a', { x: 10, y: 20 });
  return s;
}

describe('the canvas objects list', () => {
  it('lists maps, nodes and paths under their own names', () => {
    const s = board();
    const map = { id: 'm1', kind: 'custom' as const, customIconId: 'map-world', position: { x: 5, y: 6 }, backdrop: { width: 1512, locked: true } };
    s.annotationLayer.add(map);
    const rows = listObjects(s);
    expect(rows.find((r) => r.group === 'maps')).toMatchObject({ name: 'World map', detail: '1512 wide', locked: true, at: { x: 5, y: 6 }, selection: { type: 'annotation', id: map.id } });
    expect(rows.filter((r) => r.group === 'nodes').map((r) => r.name)).toContain('PAYCHECK');
    expect(rows.find((r) => r.group === 'paths')!.name).toMatch(/^PAYCHECK → /);
  });

  it('unlocks and locks maps and nodes, keeping the map’s other settings', () => {
    const s = board();
    const map = { id: 'm2', kind: 'custom' as const, customIconId: 'map-usa', position: { x: 0, y: 0 }, backdrop: { width: 900, locked: true, tint: '#ff0000' } };
    s.annotationLayer.add(map);
    const flip = (id: string) => toggleObjectLock(listObjects(s).find((r) => r.selection.id === id)!, s);
    flip(map.id);
    expect(s.annotationLayer.get(map.id)!.backdrop).toEqual({ width: 900, locked: false, tint: '#ff0000' });
    flip('a');
    expect(s.skinConfig.getNodeLocked('a')).toBe(true);
  });

  it('searches names and details, every word', () => {
    const rows = listObjects(board());
    expect(filterObjects(rows, 'pay e1').map((r) => r.group)).toEqual(['paths']);
    expect(filterObjects(rows, '')).toHaveLength(rows.length);
    expect(filterObjects(rows, 'zzz')).toEqual([]);
  });
});
