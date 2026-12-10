import { Decoration, DecorationSet } from 'prosemirror-view';
import type { Node as PMNode } from 'prosemirror-model';
import { childEndingAfter, childStart } from './fragment-index';

// Building or adding to a decoration set walks every child of the node and, for each one, scans
// every decoration still unplaced, so a long note with many decorations costs children times
// decorations. For a node with many children this version places each decoration in its child by
// binary search and then builds the same tree the stock code builds.

const MIN_CHILDREN = 128;
const PATCHED = Symbol.for('mnemo.decorationBuild');

interface SetInternals {
  readonly local: readonly Decoration[];
  readonly children: readonly (number | DecorationSet)[];
  addInner(doc: PMNode, decorations: (Decoration | null)[], offset: number): DecorationSet;
}

interface DecorationInternals {
  readonly from: number;
  readonly to: number;
  readonly type: { valid(node: PMNode, span: Decoration): boolean };
}

type Create = (doc: PMNode, decorations: Decoration[]) => DecorationSet;
type AddInner = (this: DecorationSet, doc: PMNode, decorations: (Decoration | null)[], offset: number) => DecorationSet;

const SetClass = DecorationSet as unknown as new (local: Decoration[], children: (number | DecorationSet)[]) => DecorationSet;
const DecorationClass = Decoration as unknown as new (from: number, to: number, type: unknown) => Decoration;

/** The unpatched functions, kept for tests that compare against them. */
export const stockDecorationBuild: { create?: Create; addInner?: AddInner } = {};

const byPos = (a: Decoration, b: Decoration) => a.from - b.from || a.to - b.to;

function moveSpans(spans: Decoration[], offset: number): Decoration[] {
  if (!offset || !spans.length) return spans;
  return spans.map((span) => new DecorationClass(span.from + offset, span.to + offset, (span as unknown as DecorationInternals).type));
}

function withoutNulls(spans: (Decoration | null)[]): Decoration[] {
  return spans.filter((span): span is Decoration => span != null);
}

function dropInvalid(node: PMNode, spans: Decoration[]): void {
  for (let i = 0; i < spans.length; i++) {
    if (!(spans[i] as unknown as DecorationInternals).type.valid(node, spans[i])) spans.splice(i--, 1);
  }
}

// Takes every span that lies strictly inside one non-leaf child, grouped by child index, and leaves null in its place.
function partition(spans: (Decoration | null)[], node: PMNode, offset: number): Map<number, Decoration[]> | null {
  const fragment = node.content;
  const count = node.childCount;
  let found: Map<number, Decoration[]> | null = null;
  for (let i = 0; i < spans.length; i++) {
    const span = spans[i];
    if (!span) continue;
    const from = span.from - offset;
    const index = childEndingAfter(fragment, from);
    if (index >= count) continue;
    const child = node.child(index);
    if (child.isLeaf) continue;
    const start = childStart(fragment, index);
    if (from <= start || span.to - offset >= start + child.nodeSize) continue;
    found ??= new Map();
    const list = found.get(index);
    if (list) list.push(span);
    else found.set(index, [span]);
    spans[i] = null;
  }
  return found;
}

// The subtree the stock code builds for a child from spans measured from `offset`.
function subtree(create: Create, child: PMNode, spans: Decoration[], offset: number): DecorationSet {
  return create(child, moveSpans(spans, -offset));
}

function buildLarge(create: Create, spans: (Decoration | null)[], node: PMNode): DecorationSet {
  const found = partition(spans, node, 0);
  const children: (number | DecorationSet)[] = [];
  if (found) {
    for (const index of [...found.keys()].sort((a, b) => a - b)) {
      const child = node.child(index);
      const start = childStart(node.content, index);
      const set = subtree(create, child, found.get(index)!, start + 1);
      if (set !== DecorationSet.empty) children.push(start, start + child.nodeSize, set);
    }
  }
  const locals = (found ? withoutNulls(spans) : (spans as Decoration[])).sort(byPos);
  dropInvalid(node, locals);
  return locals.length || children.length ? new SetClass(locals, children) : DecorationSet.empty;
}

export function installDecorationBuild(): void {
  const statics = DecorationSet as unknown as { create: Create; [PATCHED]?: true };
  if (statics[PATCHED]) return;
  const proto = DecorationSet.prototype as unknown as { addInner: AddInner };
  const create = statics.create;
  const addInner = proto.addInner;
  stockDecorationBuild.create = create;
  stockDecorationBuild.addInner = addInner;

  statics.create = function (doc: PMNode, decorations: Decoration[]): DecorationSet {
    if (!decorations.length || doc.childCount < MIN_CHILDREN) return create.call(DecorationSet, doc, decorations);
    return buildLarge(statics.create, decorations, doc);
  };

  proto.addInner = function (this: DecorationSet, doc: PMNode, decorations: (Decoration | null)[], offset: number): DecorationSet {
    if (doc.childCount < MIN_CHILDREN) return addInner.call(this, doc, decorations, offset);
    const own = this as unknown as SetInternals;
    const found = partition(decorations, doc, offset);
    let children: (number | DecorationSet)[] | null = null;
    let childIndex = 0;
    if (found) {
      for (const index of [...found.keys()].sort((a, b) => a - b)) {
        const childNode = doc.child(index);
        const childOffset = childStart(doc.content, index);
        const spans = found.get(index)!;
        children ??= own.children.slice();
        while (childIndex < children.length && (children[childIndex] as number) < childOffset) childIndex += 3;
        if (children[childIndex] === childOffset) {
          children[childIndex + 2] = (children[childIndex + 2] as unknown as SetInternals).addInner(childNode, spans, offset + childOffset + 1);
        } else {
          children.splice(childIndex, 0, childOffset, childOffset + childNode.nodeSize, subtree(statics.create, childNode, spans, offset + childOffset + 1));
        }
        childIndex += 3;
      }
    }
    const local = moveSpans(found ? withoutNulls(decorations) : (decorations as Decoration[]), -offset);
    dropInvalid(doc, local);
    return new SetClass(local.length ? own.local.concat(local).sort(byPos) : (own.local as Decoration[]), children ?? (own.children as (number | DecorationSet)[]));
  };
  statics[PATCHED] = true;
}
