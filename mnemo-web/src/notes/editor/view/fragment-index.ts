import { Fragment, type Node as PMNode } from 'prosemirror-model';

// ProseMirror finds the child at a position by walking the children from the start. In a long note that is half
// the note on average. A fragment never changes. The child end offsets of a long one are therefore kept and
// searched by bisection.

const MIN_CHILDREN = 128;
const PATCHED = Symbol.for('mnemo.fragmentIndex');

interface FragmentInternals {
  readonly content: readonly PMNode[];
  readonly size: number;
}

type NodesBetween = (
  this: Fragment,
  from: number,
  to: number,
  f: (node: PMNode, pos: number, parent: PMNode | null, index: number) => boolean | void,
  nodeStart?: number,
  parent?: PMNode,
) => void;

const endsOf = new WeakMap<Fragment, Float64Array>();

function ends(fragment: Fragment): Float64Array {
  let cached = endsOf.get(fragment);
  if (!cached) {
    const content = (fragment as unknown as FragmentInternals).content;
    cached = new Float64Array(content.length);
    let pos = 0;
    for (let i = 0; i < content.length; i++) {
      pos += content[i].nodeSize;
      cached[i] = pos;
    }
    endsOf.set(fragment, cached);
  }
  return cached;
}

/**
 * Where child `index` of a fragment starts, read from the kept end offsets. Passing the child count returns the
 * end.
 */
export function childStart(fragment: Fragment, index: number): number {
  return index === 0 ? 0 : ends(fragment)[index - 1];
}

/** The child of a long fragment that starts exactly at offset, or -1. */
export function childAtStart(fragment: Fragment, offset: number): number {
  if (offset === 0) return fragment.childCount > 0 ? 0 : -1;
  const table = ends(fragment);
  const i = firstEndingAfter(table, offset, true);
  return i < table.length - 1 && table[i] === offset ? i + 1 : -1;
}

/** The first child of a long fragment that ends after pos. */
export function childEndingAfter(fragment: Fragment, pos: number): number {
  return firstEndingAfter(ends(fragment), pos, false);
}

// The first child whose end is at or past pos (inclusive) or strictly past it.
function firstEndingAfter(table: Float64Array, pos: number, inclusive: boolean): number {
  let lo = 0;
  let hi = table.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (inclusive ? table[mid] >= pos : table[mid] > pos) hi = mid;
    else lo = mid + 1;
  }
  return lo;
}

export function installFragmentIndex(): void {
  const proto = Fragment.prototype as unknown as {
    findIndex: (pos: number) => { index: number; offset: number };
    nodesBetween: NodesBetween;
    replaceChild: (index: number, node: PMNode) => Fragment;
    eq: (other: Fragment) => boolean;
    [PATCHED]?: true;
  };
  if (proto[PATCHED]) return;
  const findIndex = proto.findIndex;
  const nodesBetween = proto.nodesBetween;
  const replaceChild = proto.replaceChild;
  const eq = proto.eq;

  // Typing replaces one child. The new fragment's offsets are the old ones shifted after that child.
  proto.replaceChild = function (this: Fragment, index: number, node: PMNode) {
    const next = replaceChild.call(this, index, node);
    const table = next === this ? undefined : endsOf.get(this);
    if (table) {
      const delta = (next as unknown as FragmentInternals).size - (this as unknown as FragmentInternals).size;
      const shifted = table.slice();
      if (delta !== 0) for (let i = index; i < shifted.length; i++) shifted[i] += delta;
      endsOf.set(next, shifted);
    }
    return next;
  };

  // Fragments of different sizes are never equal. Checking the size first avoids comparing every child of a long
  // note.
  proto.eq = function (this: Fragment, other: Fragment) {
    if ((this as unknown as FragmentInternals).size !== (other as unknown as FragmentInternals).size) return false;
    return eq.call(this, other);
  };

  // Returns the same shared object as the stock version. Callers that read it at once still work.
  const found = { index: 0, offset: 0 };
  proto.findIndex = function (this: Fragment, pos: number) {
    const internals = this as unknown as FragmentInternals;
    if (internals.content.length < MIN_CHILDREN || pos <= 0 || pos >= internals.size) return findIndex.call(this, pos);
    const table = ends(this);
    const i = firstEndingAfter(table, pos, true);
    if (table[i] === pos) {
      found.index = i + 1;
      found.offset = table[i];
    } else {
      found.index = i;
      found.offset = i === 0 ? 0 : table[i - 1];
    }
    return found;
  };

  proto.nodesBetween = function (this: Fragment, from, to, f, nodeStart = 0, parent) {
    const content = (this as unknown as FragmentInternals).content;
    if (content.length < MIN_CHILDREN || from <= 0) return nodesBetween.call(this, from, to, f, nodeStart, parent);
    const table = ends(this);
    let i = firstEndingAfter(table, from, false);
    let pos = i === 0 ? 0 : table[i - 1];
    for (; pos < to && i < content.length; i++) {
      const child = content[i];
      const end = table[i];
      if (f(child, nodeStart + pos, parent || null, i) !== false && child.content.size) {
        const start = pos + 1;
        child.nodesBetween(Math.max(0, from - start), Math.min(child.content.size, to - start), f, nodeStart + start);
      }
      pos = end;
    }
  };
  proto[PATCHED] = true;
}
