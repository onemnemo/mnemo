import { DecorationSet, type Decoration } from 'prosemirror-view';
import type { Node as PMNode } from 'prosemirror-model';

// ProseMirror calls forChild once per child while drawing a node. The stock version scans every child set and
// local decoration each time and is slow in a long note. This version finds the child set by binary search. It
// skips the local scan when there are no inline decorations.

interface SetInternals {
  readonly local: readonly Decoration[];
  readonly children: readonly (number | DecorationSet)[];
}

type ForChild = (this: DecorationSet, offset: number, node: PMNode) => DecorationSet;

const PATCHED = Symbol.for('mnemo.decorationLookup');
const hasInline = new WeakMap<DecorationSet, boolean>();

function inlineLocals(set: DecorationSet): boolean {
  let known = hasInline.get(set);
  if (known === undefined) {
    known = (set as unknown as SetInternals).local.some((deco) => (deco as unknown as { inline: boolean }).inline);
    hasInline.set(set, known);
  }
  return known;
}

function childAt(children: readonly (number | DecorationSet)[], offset: number): DecorationSet | undefined {
  let lo = 0;
  let hi = children.length / 3 - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const start = children[mid * 3] as number;
    if (start === offset) return children[mid * 3 + 2] as DecorationSet;
    if (start < offset) lo = mid + 1;
    else hi = mid - 1;
  }
  return undefined;
}

export function installDecorationLookup(): void {
  const proto = DecorationSet.prototype as unknown as { forChild: ForChild; [PATCHED]?: true };
  if (proto[PATCHED]) return;
  const original = proto.forChild;
  proto.forChild = function forChild(this: DecorationSet, offset: number, node: PMNode): DecorationSet {
    if (this === DecorationSet.empty) return this;
    // Inline decorations crossing into the child need the stock path because it builds a group.
    if (inlineLocals(this)) return original.call(this, offset, node);
    if (node.isLeaf) return DecorationSet.empty;
    return childAt((this as unknown as SetInternals).children, offset) ?? DecorationSet.empty;
  };
  proto[PATCHED] = true;
}
