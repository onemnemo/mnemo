import type { Node as PMNode } from 'prosemirror-model';
import { DecorationSet, type Decoration, type EditorView } from 'prosemirror-view';
import { childAtStart, childStart } from './fragment-index';

// ProseMirror redraws the document by visiting every top-level block on each update, comparing it
// with the block drawn before and asking its decorations for each one. In a long note that visit is
// most of a keystroke. Only the run of blocks that changed, and blocks that are marked dirty or
// carry decorations now or before, need a look, so this path updates those and leaves the rest
// alone. A long replaced run, a moved block, a composition, widgets or an inline decoration across
// blocks at the top level go to the stock path.

const MIN_CHILDREN = 256;
const NOT_DIRTY = 0;
const CHILD_DIRTY = 1;
const PATCHED = Symbol.for('mnemo.topLevelUpdate');

interface Desc {
  parent: Desc | undefined;
  node: PMNode | undefined;
  children: Desc[];
  dom: Node;
  contentDOM: HTMLElement | null;
  dirty: number;
  outerDeco: readonly Decoration[];
  innerDeco: DecorationSet;
  update(node: PMNode, outer: readonly Decoration[], inner: DecorationSet, view: EditorView): boolean;
  updateChildren(view: EditorView, pos: number): void;
  posBeforeChild(child: Desc): number;
  destroy(): void;
}

interface DescClass {
  prototype: Desc & { [PATCHED]?: true };
  create(parent: Desc, node: PMNode, outer: readonly Decoration[], inner: DecorationSet, view: EditorView, pos: number): Desc;
}

interface DecoInternals {
  readonly members?: readonly DecorationSet[];
  readonly children?: readonly (number | DecorationSet)[];
  locals(node: PMNode): readonly Decoration[];
}

interface ViewInternals {
  readonly docView: Desc;
  readonly composing: boolean;
  trackWrites: Node | null;
}

function sameOuter(a: readonly Decoration[], b: readonly Decoration[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (!(a[i] as unknown as { type: { eq(o: unknown): boolean } }).type.eq((b[i] as unknown as { type: unknown }).type)) return false;
  }
  return true;
}

function decoratedOffsets(deco: DecorationSet, out: Set<number>): void {
  const internals = deco as unknown as DecoInternals;
  if (internals.members) {
    for (const member of internals.members) decoratedOffsets(member, out);
    return;
  }
  const children = internals.children ?? [];
  for (let i = 0; i < children.length; i += 3) out.add(children[i] as number);
}

// Larger replacements, and any that move a block, go to the stock path, which reuses moved blocks.
const MAX_REPLACED = 64;

// Returns false when the stock path has to run.
function updateTop(top: Desc, view: EditorView): boolean {
  const internals = view as unknown as ViewInternals;
  const doc = top.node;
  const contentDOM = top.contentDOM;
  if (!doc || !contentDOM || internals.composing || top.dirty > CHILD_DIRTY) return false;
  const kids = top.children;
  const count = doc.childCount;
  const oldCount = kids.length;
  if (count < MIN_CHILDREN && oldCount < MIN_CHILDREN) return false;

  const deco = top.innerDeco;
  const locals = (deco as unknown as DecoInternals).locals(doc);
  for (const local of locals) {
    const kind = local as unknown as { inline: boolean; widget: boolean };
    if (kind.inline || kind.widget) return false;
  }

  // The run of blocks that changed, found by matching the drawn blocks from both ends.
  const content = (doc.content as unknown as { content: readonly PMNode[] }).content;
  const shared = Math.min(count, oldCount);
  let head = 0;
  while (head < shared) {
    const node = kids[head].node;
    if (node === undefined) return false;
    if (node !== content[head]) break;
    head++;
  }
  let tail = 0;
  while (tail < shared - head) {
    const node = kids[oldCount - 1 - tail].node;
    if (node === undefined) return false;
    if (node !== content[count - 1 - tail]) break;
    tail++;
  }
  const oldRun = oldCount - head - tail;
  const newRun = count - head - tail;
  if (oldRun > MAX_REPLACED || newRun > MAX_REPLACED) return false;
  const replaced = kids.slice(head, head + oldRun);
  for (const kid of replaced) if (kid.node === undefined) return false;
  const old = new Set(replaced.map((kid) => kid.node));
  for (let i = head; i < head + newRun; i++) if (old.has(content[i])) return false;

  const outerAt = new Map<number, Decoration[]>();
  for (const local of locals) {
    const list = outerAt.get(local.from);
    if (list) list.push(local);
    else outerAt.set(local.from, [local]);
  }
  const decorated: number[] = [];
  const offsets = new Set<number>(outerAt.keys());
  decoratedOffsets(deco, offsets);
  for (const offset of offsets) {
    const index = childAtStart(doc.content, offset);
    // A decoration that does not sit on a block start means the stock path should draw it.
    if (index < 0) return false;
    decorated.push(index);
  }

  const decoFor = (index: number) => {
    const child = content[index];
    const offset = childStart(doc.content, index);
    const outer = outerAt.get(offset) ?? [];
    const inner = deco.forChild(offset, child) as unknown as DecorationSet;
    return { child, offset, outer, inner };
  };

  const descClass = Object.getPrototypeOf(top).constructor as DescClass;
  let detached = oldRun !== newRun;
  let wrote = detached;
  const swap = (before: Node, after: Node) => {
    wrote = true;
    if (before.parentNode === contentDOM) contentDOM.replaceChild(after, before);
    else detached = true;
  };
  const create = (index: number) => {
    const { child, offset, outer, inner } = decoFor(index);
    const fresh = descClass.create(top, child, outer, inner, view, offset);
    if (fresh.contentDOM) fresh.updateChildren(view, offset + 1);
    return fresh;
  };

  // The changed run: blocks drawn before are updated in place where they can be, which keeps the caret's element.
  // Each view goes into the child list as soon as it exists, so a later block of the run gets its position from the new sizes.
  for (let k = 0; k < newRun; k++) {
    const index = head + k;
    if (k >= oldRun) {
      kids.splice(index, 0, create(index));
      continue;
    }
    const kid = replaced[k];
    const { child, outer, inner } = decoFor(index);
    const before = kid.dom;
    if (kid.update(child, outer, inner, view)) {
      if (kid.dom !== before) swap(before, kid.dom);
      continue;
    }
    const fresh = create(index);
    swap(before, fresh.dom);
    kid.destroy();
    kids[index] = fresh;
  }
  for (let k = newRun; k < oldRun; k++) {
    const kid = replaced[k];
    if (kid.dom.parentNode === contentDOM) contentDOM.removeChild(kid.dom);
    kid.destroy();
  }
  if (oldRun > newRun) kids.splice(head + newRun, oldRun - newRun);

  // Outside the run: blocks marked dirty, and blocks with decorations now or before.
  const candidates = new Set<number>();
  for (let i = 0; i < count; i++) {
    if (i === head && newRun > 0) {
      i += newRun - 1;
      continue;
    }
    const kid = kids[i];
    if (kid.dirty !== NOT_DIRTY || kid.outerDeco.length > 0 || kid.innerDeco !== DecorationSet.empty) candidates.add(i);
  }
  for (const index of decorated) if (index < head || index >= head + newRun) candidates.add(index);

  for (const index of candidates) {
    const { child, offset, outer, inner } = decoFor(index);
    const kid = kids[index];
    if (kid.node === child && kid.dirty === NOT_DIRTY && sameOuter(outer, kid.outerDeco) && (inner as unknown as { eq(other: unknown): boolean }).eq(kid.innerDeco)) continue;

    const before = kid.dom;
    if (kid.update(child, outer, inner, view)) {
      if (kid.dom !== before) swap(before, kid.dom);
      continue;
    }
    const fresh = descClass.create(top, child, outer, inner, view, offset);
    if (fresh.contentDOM) fresh.updateChildren(view, offset + 1);
    swap(before, fresh.dom);
    kid.destroy();
    kids[index] = fresh;
  }
  // Inserted blocks, and any block whose old element had already left the editor, are put in
  // place by bringing the whole child list in order.
  if (detached) syncChildren(contentDOM, kids);
  if (wrote && internals.trackWrites === contentDOM) internals.trackWrites = null;
  return true;
}

function syncChildren(parent: HTMLElement, kids: readonly Desc[]): void {
  let dom = parent.firstChild;
  for (const kid of kids) {
    if (kid.dom.parentNode === parent) {
      while (dom && dom !== kid.dom) {
        const next: ChildNode | null = dom.nextSibling;
        parent.removeChild(dom);
        dom = next;
      }
      dom = kid.dom.nextSibling;
    } else {
      parent.insertBefore(kid.dom, dom);
    }
  }
  while (dom) {
    const next: ChildNode | null = dom.nextSibling;
    parent.removeChild(dom);
    dom = next;
  }
}

export function installTopLevelUpdate(view: EditorView): void {
  const top = (view as unknown as ViewInternals).docView;
  const proto = Object.getPrototypeOf(top) as Desc & { [PATCHED]?: true };
  if (proto[PATCHED]) return;
  const stock = proto.updateChildren;
  const stockPosBefore = proto.posBeforeChild;
  // While the stock path rebuilds the child list, positions come from the stock sum over the list.
  const rebuilding = new WeakSet<Desc>();
  proto.updateChildren = function (this: Desc, editorView: EditorView, pos: number): void {
    if (this.parent !== undefined || this !== (editorView as unknown as ViewInternals).docView) {
      stock.call(this, editorView, pos);
      return;
    }
    if (updateTop(this, editorView)) return;
    rebuilding.add(this);
    try {
      stock.call(this, editorView, pos);
    } finally {
      rebuilding.delete(this);
    }
  };
  // The stock version sums the sizes of every block before the child, which each block that updates asks for.
  proto.posBeforeChild = function (this: Desc, child: Desc): number {
    const node = this.node;
    if (this.parent !== undefined || !node || node.childCount < MIN_CHILDREN || rebuilding.has(this) || this.children.length !== node.childCount) {
      return stockPosBefore.call(this, child);
    }
    const index = this.children.indexOf(child);
    if (index < 0) return stockPosBefore.call(this, child);
    return childStart(node.content, index);
  };
  proto[PATCHED] = true;
}
