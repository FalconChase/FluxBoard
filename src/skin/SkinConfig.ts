import type { NodeId, EdgeId } from '../core/types';
import { type EdgeSkin, defaultEdgeSkin } from './pathSkin';
import type { AnnotationIconKind } from './annotationIcons';
import type { NodeCharacter } from './reactiveCharacter';
import { currentCharacterId, currentSlots } from './legacyAssets';
import type { SfxId } from './sfx';
import type { MotionSettings } from '../core/motion';

/** Falcon, 2026-09-09 ("add icon on the node properties with the
 * same configuration [as the annotation icon]"): an opt-in
 * built-in-icon override drawn on top of a node's own octagon body
 * (nodeSkin.ts's drawNode), same Size/Badge/Badge-color shape the
 * annotation Icon panel already uses. Skin-owned like everything
 * else in this file -- purely cosmetic, no Logic meaning. */
/** Falcon, 2026-10-28 ("make 50 by default"): the diameter, in world
 * units, a node's icon override draws at when it has no `iconSize` of
 * its own. One shared value so the renderer (nodeSkin.ts) and the
 * Properties panel's Size field can't drift apart. */
export const NODE_ICON_DEFAULT_SIZE = 50;

export interface NodeIconSkin {
  icon: AnnotationIconKind;
  iconSize?: number;
  /** Animated icons only (animatedIcons.ts): 'triggered' plays by the
   * node's own activity (idle/working/blocked), 'continuous' loops
   * always, regardless of logic. Unset = triggered. */
  animMode?: 'triggered' | 'continuous';
  badge?: boolean;
  badgeColor?: string;
  /** Falcon, 2026-09-09 ("add the label feature properties as how
   * the icon also have its properties adopted on the node's icon
   * section"): same Label + Font shape the annotation Icon panel
   * has, drawn under the node's icon glyph the same way. */
  label?: string;
  fontSize?: number;
  fontFamily?: string;
  color?: string;
  bold?: boolean;
  italic?: boolean;
}

/**
 * SkinConfig — the skin layer's own data, keyed by the same ids the
 * logic-layer GraphModel uses (design doc §2 — floor owns positions,
 * skin owns cosmetics, logic never touches either). Mirrors
 * FloorLayout's pattern: a separate store rather than fields bolted
 * onto NodeDef/EdgeDef, so the strict "each layer only reads the one
 * below it" invariant holds structurally, not just by convention.
 *
 * Node z-order (design doc §4.5) lives here as a per-node override;
 * the interactive "bring to front / send to back" UI action lands in
 * Milestone 5, but the data model and render-time sort are ready now.
 */
export class SkinConfig {
  private nodeZIndex = new Map<NodeId, number>();
  private nodeLocked = new Map<NodeId, boolean>();
  private edgeSkins = new Map<EdgeId, EdgeSkin>();
  private nodeIcons = new Map<NodeId, NodeIconSkin>();
  private nodeCharacters = new Map<NodeId, NodeCharacter>();
  private nodeSounds = new Map<NodeId, SfxId>();
  private nodeMotions = new Map<NodeId, MotionSettings>();
  private nodeSoundVolumes = new Map<NodeId, number>();

  setNodeZIndex(nodeId: NodeId, zIndex: number): void {
    this.nodeZIndex.set(nodeId, zIndex);
  }

  getNodeZIndex(nodeId: NodeId): number {
    return this.nodeZIndex.get(nodeId) ?? 0;
  }

  /** Locked = drag-to-move is a no-op for this node (Milestone 5).
   * Purely a UI affordance — logic/floor/skin rendering don't care,
   * only FluxCanvas's pointer handling reads this. Defaults to
   * unlocked, keeping the free-canvas design pillar (design doc §1)
   * as the default rather than something opted out of. */
  setNodeLocked(nodeId: NodeId, locked: boolean): void {
    this.nodeLocked.set(nodeId, locked);
  }

  getNodeLocked(nodeId: NodeId): boolean {
    return this.nodeLocked.get(nodeId) ?? false;
  }

  /** One guide strength for every Glow stream path on the board. */
  setAllGlowGuides(glowGuide: number): void {
    for (const [id, skin] of this.edgeSkins) {
      if (skin.style === 'glow') this.edgeSkins.set(id, { ...skin, glowGuide });
    }
  }

  /** Partial update, same merge convention as setEdgeSkin -- only
   * the given fields change. Passing `undefined` (via removeNodeIcon)
   * is how the override is cleared entirely, since an empty/default
   * NodeIconSkin is still "has an icon", just an unconfigured one. */
  setNodeIcon(nodeId: NodeId, patch: Partial<NodeIconSkin> & { icon?: AnnotationIconKind }): void {
    const current = this.nodeIcons.get(nodeId);
    const icon = patch.icon ?? current?.icon;
    if (!icon) return;
    this.nodeIcons.set(nodeId, { ...current, ...patch, icon });
  }

  getNodeIcon(nodeId: NodeId): NodeIconSkin | undefined {
    return this.nodeIcons.get(nodeId);
  }

  /** Clears the override entirely, back to the node kind's plain
   * default icon. */
  removeNodeIcon(nodeId: NodeId): void {
    this.nodeIcons.delete(nodeId);
  }

  /** A reactive character drawn on the node in place of its glyph or
   * icon (reactiveCharacter.ts). Partial update; needs a `character`. */
  setNodeCharacter(nodeId: NodeId, patch: Partial<NodeCharacter>): void {
    const current = this.nodeCharacters.get(nodeId);
    const character = patch.character ?? current?.character;
    if (!character) return;
    const slots = patch.slots ?? current?.slots;
    this.nodeCharacters.set(nodeId, { ...current, ...patch, character: currentCharacterId(character), ...(slots ? { slots: currentSlots(slots) } : {}) });
  }

  getNodeCharacter(nodeId: NodeId): NodeCharacter | undefined {
    return this.nodeCharacters.get(nodeId);
  }

  removeNodeCharacter(nodeId: NodeId): void {
    this.nodeCharacters.delete(nodeId);
  }

  /** Opt-in living motion (core/motion.ts); undefined = holds still. */
  setNodeMotion(nodeId: NodeId, motion: MotionSettings | undefined): void {
    if (motion && motion.mode !== 'none') this.nodeMotions.set(nodeId, { ...motion });
    else this.nodeMotions.delete(nodeId);
  }

  getNodeMotion(nodeId: NodeId): MotionSettings | undefined {
    return this.nodeMotions.get(nodeId);
  }

  /** The node's own pick of sound and volume (sfx.ts's nodeSfx gives the
   * defaults). A source plays as it sends an item, others as they receive. */
  setNodeSound(nodeId: NodeId, sound: SfxId | undefined): void {
    if (sound) this.nodeSounds.set(nodeId, sound);
    else this.nodeSounds.delete(nodeId);
  }

  getNodeSound(nodeId: NodeId): SfxId | undefined {
    return this.nodeSounds.get(nodeId);
  }

  /** 0..1; undefined goes back to the default for the node's kind. */
  setNodeSoundVolume(nodeId: NodeId, volume: number | undefined): void {
    if (volume === undefined) this.nodeSoundVolumes.delete(nodeId);
    else this.nodeSoundVolumes.set(nodeId, Math.max(0, Math.min(1, volume)));
  }

  getNodeSoundVolume(nodeId: NodeId): number | undefined {
    return this.nodeSoundVolumes.get(nodeId);
  }

  /** Partial update — only the given fields change, everything else
   * (or the shared default) is preserved. */
  setEdgeSkin(edgeId: EdgeId, skin: Partial<EdgeSkin>): void {
    const current = this.edgeSkins.get(edgeId) ?? defaultEdgeSkin;
    this.edgeSkins.set(edgeId, { ...current, ...skin });
  }

  getEdgeSkin(edgeId: EdgeId): EdgeSkin {
    return this.edgeSkins.get(edgeId) ?? defaultEdgeSkin;
  }

  /** Drops whatever skin state a deleted node/edge had (Milestone 5
   * deletion) — otherwise it just sits here orphaned forever, since
   * nothing else ever removes a map entry on its own. Safe to call
   * even if there was never any override to begin with. */
  removeNode(nodeId: NodeId): void {
    this.nodeZIndex.delete(nodeId);
    this.nodeLocked.delete(nodeId);
    this.nodeIcons.delete(nodeId);
    this.nodeCharacters.delete(nodeId);
    this.nodeSounds.delete(nodeId);
    this.nodeSoundVolumes.delete(nodeId);
    this.nodeMotions.delete(nodeId);
  }

  removeEdge(edgeId: EdgeId): void {
    this.edgeSkins.delete(edgeId);
  }
}
