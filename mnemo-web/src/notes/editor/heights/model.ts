import type { Node as PMNode } from 'prosemirror-model';
import { Fenwick } from './fenwick';
import { DEFAULT_MARGINS, gapBetween, type Margins } from './gaps';
import { blockHash } from './hash';

export interface HeightRow {
  readonly hash: number;
  readonly height: number;
}

// The margin rules of a block depend on its type and heading level.
export function layoutClass(node: PMNode): string {
  const level: unknown = node.attrs.level;
  return typeof level === 'number' ? `${node.type.name}:${String(level)}` : node.type.name;
}

export interface HeightModelOptions {
  readonly estimate: (node: PMNode) => number;
}

// Border-box height and offset of every top-level block. A block with no stored height falls back to the estimate.
export class HeightModel {
  private nodes: readonly PMNode[] = [];
  private heights = new Float64Array(0);
  private exact = new Uint8Array(0);
  private classes: string[] = [];
  private tree = new Fenwick([]);
  private readonly rows = new Map<string, HeightRow>();
  private byNode = new WeakMap<PMNode, number>();
  private estimates = new WeakMap<PMNode, number>();
  private readonly margins = new Map<string, Margins>();
  private readonly dirtyRows = new Map<string, HeightRow>();
  private changedIndices = new Set<number>();
  private estimate: (node: PMNode) => number;

  constructor(options: HeightModelOptions) {
    this.estimate = options.estimate;
  }

  get count(): number {
    return this.nodes.length;
  }

  node(index: number): PMNode {
    return this.nodes[index];
  }

  classOf(index: number): string {
    return this.classes[index];
  }

  isExact(index: number): boolean {
    return this.exact[index] === 1;
  }

  exactCount(): number {
    let count = 0;
    for (let i = 0; i < this.exact.length; i += 1) count += this.exact[i];
    return count;
  }

  height(index: number): number {
    return this.heights[index];
  }

  // Everything measured or estimated belongs to one column width, so a new width starts from nothing.
  resetForWidth(estimate: (node: PMNode) => number): void {
    this.estimate = estimate;
    this.rows.clear();
    this.dirtyRows.clear();
    this.byNode = new WeakMap();
    this.estimates = new WeakMap();
    this.rebuild(this.nodes);
  }

  setMargins(entries: Iterable<readonly [string, Margins]>): boolean {
    let changed = false;
    for (const [name, margins] of entries) {
      const known = this.margins.get(name);
      if (
        known &&
        known.topPositive === margins.topPositive &&
        known.topNegative === margins.topNegative &&
        known.bottomPositive === margins.bottomPositive &&
        known.bottomNegative === margins.bottomNegative
      )
        continue;
      this.margins.set(name, margins);
      changed = true;
    }
    if (changed) this.rebuild(this.nodes);
    return changed;
  }

  hasMargins(name: string): boolean {
    return this.margins.has(name);
  }

  loadRows(sids: readonly string[], hashes: readonly number[], heights: readonly number[]): void {
    for (let i = 0; i < sids.length; i += 1) this.rows.set(sids[i], { hash: hashes[i], height: heights[i] });
    this.rebuild(this.nodes);
  }

  // The stored height of a node when its sid and content match a row.
  stored(node: PMNode): number | undefined {
    const sid = node.attrs.sid as string;
    const row = sid ? this.rows.get(sid) : undefined;
    if (row && row.hash === blockHash(node)) return row.height;
    return this.byNode.get(node);
  }

  // What a block of this node is expected to measure, without a position in the document.
  heightOfNode(node: PMNode): number {
    return this.stored(node) ?? this.estimateOf(node);
  }

  private estimateOf(node: PMNode): number {
    let estimated = this.estimates.get(node);
    if (estimated === undefined) {
      estimated = this.estimate(node);
      this.estimates.set(node, estimated);
    }
    return estimated;
  }

  // The indices whose node changed since the last call. Document order is shared with the caller, which drains it on every change.
  takeChanged(): number[] {
    const taken = [...this.changedIndices].sort((a, b) => a - b);
    this.changedIndices = new Set();
    return taken;
  }

  // Returns the indices whose node changed.
  setNodes(next: readonly PMNode[]): number[] {
    const changed = this.diffNodes(next);
    for (const i of changed) this.changedIndices.add(i);
    return changed;
  }

  private diffNodes(next: readonly PMNode[]): number[] {
    const previous = this.nodes;
    let head = 0;
    const shared = Math.min(previous.length, next.length);
    while (head < shared && previous[head] === next[head]) head += 1;
    if (head === previous.length && head === next.length) return [];
    let tail = 0;
    while (tail < shared - head && previous[previous.length - 1 - tail] === next[next.length - 1 - tail]) tail += 1;
    const changed: number[] = [];
    for (let i = head; i < next.length - tail; i += 1) changed.push(i);

    if (previous.length !== next.length) {
      if (previous.length === 0) this.rebuild(next);
      else this.splice(next, head, previous.length - head - tail, next.length - head - tail);
      return changed;
    }

    this.nodes = next;
    for (const i of changed) {
      this.classes[i] = layoutClass(next[i]);
      this.resolve(i);
    }
    for (const i of changed) this.refreshPitch(i - 1);
    for (const i of changed) this.refreshPitch(i);
    return changed;
  }

  // Records a measured height. Returns false when it matches what was known.
  record(index: number, height: number): boolean {
    const node = this.nodes[index];
    const known = this.exact[index] === 1 ? this.heights[index] : undefined;
    this.byNode.set(node, height);
    const sid = node.attrs.sid as string;
    if (sid) {
      const row = { hash: blockHash(node), height };
      const stored = this.rows.get(sid);
      const same = stored !== undefined && stored.hash === row.hash && Math.abs(stored.height - height) < 0.01;
      this.rows.set(sid, row);
      if (!same) this.dirtyRows.set(sid, row);
    }
    this.exact[index] = 1;
    this.heights[index] = height;
    this.refreshPitch(index);
    return known === undefined || Math.abs(known - height) >= 0.01;
  }

  dirtySize(): number {
    return this.dirtyRows.size;
  }

  // Takes the rows measured since the last call.
  takeDirty(): { sids: string[]; hashes: number[]; heights: number[] } {
    const sids: string[] = [];
    const hashes: number[] = [];
    const heights: number[] = [];
    for (const [sid, row] of this.dirtyRows) {
      sids.push(sid);
      hashes.push(row.hash);
      heights.push(row.height);
    }
    this.dirtyRows.clear();
    return { sids, hashes, heights };
  }

  // Distance from the top of the first block to the top of this one.
  offsetOf(index: number): number {
    return this.tree.prefix(index);
  }

  indexAt(offset: number): number {
    return this.tree.indexAt(offset);
  }

  // The indices that have no stored height.
  missing(): number[] {
    const out: number[] = [];
    for (let i = 0; i < this.exact.length; i += 1) if (this.exact[i] === 0) out.push(i);
    return out;
  }

  /** The margins the model assumes at the edges of a block. */
  marginsAt(index: number): Margins {
    return this.marginsOf(index);
  }

  private marginsOf(index: number): Margins {
    return this.margins.get(this.classes[index]) ?? DEFAULT_MARGINS;
  }

  /** The space between a block and the next one once their margins collapse. */
  gapAfter(index: number): number {
    if (index < 0 || index >= this.nodes.length - 1) return 0;
    return gapBetween(this.marginsOf(index), this.marginsOf(index + 1));
  }

  private resolve(index: number): void {
    const node = this.nodes[index];
    const stored = this.stored(node);
    this.heights[index] = stored ?? this.estimateOf(node);
    this.exact[index] = stored === undefined ? 0 : 1;
  }

  private refreshPitch(index: number): void {
    if (index < 0 || index >= this.nodes.length) return;
    this.tree.set(index, this.heights[index] + this.gapAfter(index));
  }

  // Blocks inserted or removed in one place keep every other block's height and class, so only the new ones are resolved.
  private splice(next: readonly PMNode[], start: number, removed: number, added: number): void {
    const keep = (from: Float64Array | Uint8Array, into: Float64Array | Uint8Array) => {
      into.set(from.subarray(0, start));
      into.set(from.subarray(start + removed), start + added);
    };
    const heights = new Float64Array(next.length);
    const exact = new Uint8Array(next.length);
    keep(this.heights, heights);
    keep(this.exact, exact);
    this.heights = heights;
    this.exact = exact;
    this.classes = this.classes.slice(0, start).concat(new Array<string>(added).fill(''), this.classes.slice(start + removed));
    this.nodes = next;
    for (let i = start; i < start + added; i += 1) {
      this.classes[i] = layoutClass(next[i]);
      this.resolve(i);
    }
    this.tree = this.tree.spliced(start, removed, new Float64Array(added));
    for (let i = start - 1; i < start + added; i += 1) this.refreshPitch(i);
  }

  private rebuild(next: readonly PMNode[]): void {
    const n = next.length;
    this.nodes = next;
    this.heights = new Float64Array(n);
    this.exact = new Uint8Array(n);
    this.classes = new Array<string>(n);
    for (let i = 0; i < n; i += 1) {
      this.classes[i] = layoutClass(next[i]);
      this.resolve(i);
    }
    const pitches = new Float64Array(n);
    for (let i = 0; i < n; i += 1) pitches[i] = this.heights[i] + this.gapAfter(i);
    this.tree = new Fenwick(pitches);
  }
}
