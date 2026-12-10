import type { Node as PMNode } from 'prosemirror-model';
import { HeightModel } from '../heights/model';
import type { SidHint } from './live-set';

export interface RealizeOptions {
  /** Scrolls the block into the viewport as scrollIntoView with block nearest would. */
  readonly scroll?: boolean;
}

// What the view-side controller offers to code that works from block positions.
export interface WindowingActions {
  /** Makes a block live now, and scrolls to it when asked. */
  realize(index: number, options?: RealizeOptions): void;
  /** The top of a block in viewport coordinates, from the height model. */
  blockTop(index: number): number;
  /** The top-level block at the top edge of the scroller, and how far into it the edge sits. */
  captureAnchor(): { sid: string; offset: number } | null;
  /** The scrollTop that puts the anchor back where it was, or null when its block is gone. */
  scrollTopFor(anchor: { sid: string; offset: number }): number | null;
  /** Keeps the blocks live while the callback runs, so their layout can be read, and lets them go after. */
  withLive<T>(indices: readonly number[], run: () => T): T;
  /** Recomputes the live set from the scroller now. */
  refresh(): void;
  /** Moves the scroll position back by what the blocks above the viewport changed. Only an engine without native anchoring does anything. */
  correctAnchor(): void;
}

// One per note. The model is shared with the height cache so shells and the cache agree on every height.
export class WindowingContext {
  readonly model: HeightModel;
  actions: WindowingActions | null = null;
  /** Sizes the shell runs again after the model changed outside a transaction. */
  shellRuns: { update(): void } | null = null;
  /** How many blocks the window edges move by. Tests use 1 so a small note still has shells. */
  windowStep: number | undefined;
  private held = false;
  private readonly dragEnds = new Set<() => void>();
  private synced: PMNode | null = null;
  private readonly pins = new Map<string, { reasons: Set<string>; index: number }>();

  constructor(estimate: (node: PMNode) => number) {
    this.model = new HeightModel({ estimate });
  }

  /** True while the scrollbar thumb is held. Work that changes heights waits for it to end. */
  get dragging(): boolean {
    return this.held;
  }

  setDragging(on: boolean): void {
    if (this.held === on) return;
    this.held = on;
    if (!on) for (const listener of [...this.dragEnds]) listener();
  }

  onDragEnd(listener: () => void): () => void {
    this.dragEnds.add(listener);
    return () => this.dragEnds.delete(listener);
  }

  // Keeps the model on the document the state holds, so every lookup in the same update agrees.
  syncDoc(doc: PMNode): void {
    if (this.synced === doc) return;
    this.synced = doc;
    // The fragment's own child array. Neither side changes it, and copying it costs a pass per update.
    this.model.setNodes(doc.content.content);
  }

  // A block with open chrome or view-local state stays live until every reason is released.
  pin(sid: string, reason: string, index = 0): () => void {
    if (sid.length === 0) return () => undefined;
    const entry = this.pins.get(sid) ?? { reasons: new Set<string>(), index };
    entry.reasons.add(reason);
    this.pins.set(sid, entry);
    return () => this.unpin(sid, reason);
  }

  unpin(sid: string, reason: string): void {
    const entry = this.pins.get(sid);
    if (!entry) return;
    entry.reasons.delete(reason);
    if (entry.reasons.size === 0) this.pins.delete(sid);
  }

  pinnedHints(): SidHint[] {
    const out: SidHint[] = [];
    for (const [sid, entry] of this.pins) out.push({ sid, index: entry.index });
    return out;
  }
}
