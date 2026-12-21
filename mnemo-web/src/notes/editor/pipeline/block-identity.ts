import { Plugin, PluginKey, Selection, type Transaction } from 'prosemirror-state';
import { Fragment, type Node as PMNode } from 'prosemirror-model';
import type { BlockRegistry } from '../registry/build';
import { changedChildren, childrenOf } from './changed-children';
import { changedRanges, type DocRange } from './invariants';
import { blockSidLength, mintSid } from '../../model/sid';
import { childEndingAfter, childStart } from '../view/fragment-index';

const identityKey = new PluginKey('notes-block-identity');

export type TakenNames = Pick<ReadonlySet<string>, 'has'>;

export interface BlockIdentityDeps {
  mintBlockSid(taken: TakenNames): string;
  newBlockId(): string;
}

const defaultDeps: BlockIdentityDeps = {
  mintBlockSid: (taken) => mintSid(taken, blockSidLength),
  newBlockId: () => crypto.randomUUID(),
};

function hasAnonymousIn(
  doc: PMNode,
  ranges: readonly DocRange[],
  registry: BlockRegistry,
): boolean {
  for (const range of ranges) {
    const from = Math.max(0, range.from);
    const to = Math.min(doc.content.size, range.to);
    if (from > to) continue;
    let found = false;
    doc.nodesBetween(from, to, (node) => {
      if (found) return false;
      if (!registry.byNodeName.has(node.type.name)) return true;
      if (node.attrs.sid === '' || node.attrs.id === '') found = true;
      return !found;
    });
    if (found) return true;
  }
  return false;
}

// A block is never inline so a range within one line cannot have built one.
function mayHaveBuiltBlocks(doc: PMNode, ranges: readonly DocRange[]): boolean {
  const limit = doc.content.size;
  for (const range of ranges) {
    const from = Math.min(Math.max(0, range.from), limit);
    const to = Math.min(Math.max(0, range.to), limit);
    if (to < from) return true;
    const $from = doc.resolve(from);
    if (!$from.parent.isTextblock || !$from.sameParent(doc.resolve(to))) return true;
  }
  return false;
}

interface Repeat {
  readonly sid: boolean;
  readonly id: boolean;
}

interface IdentityIndex {
  readonly taken: TakenNames & { add(sid: string): void };
  readonly repeats: ReadonlyMap<number, Repeat>;
}

// Finds the later uses of each repeated name in the given top-level blocks. The blocks must be in document order
// and hold every use of the name.
function repeatsIn(doc: PMNode, blocks: readonly number[], counts: Counts, registry: BlockRegistry): Map<number, Repeat> {
  const sids = new Set<string>();
  const ids = new Set<string>();
  const repeats = new Map<number, Repeat>();
  const visit = (node: PMNode, pos: number): void => {
    if (!registry.byNodeName.has(node.type.name)) return;
    const sid = String(node.attrs.sid ?? '');
    const id = String(node.attrs.id ?? '');
    const repeat = { sid: sids.has(sid), id: ids.has(id) };
    if (counts.repeatedSids.has(sid)) sids.add(sid);
    if (counts.repeatedIds.has(id)) ids.add(id);
    if (repeat.sid || repeat.id) repeats.set(pos, repeat);
  };
  for (const i of blocks) {
    const start = childStart(doc.content, i);
    const block = doc.child(i);
    visit(block, start);
    block.descendants((node, pos) => {
      visit(node, start + 1 + pos);
      return true;
    });
  }
  return repeats;
}

// index.taken grows as sids are minted so one walk cannot mint a collision.
function reidentify(
  node: PMNode,
  pos: number,
  registry: BlockRegistry,
  index: IdentityIndex,
  deps: BlockIdentityDeps,
): PMNode {
  // Rebuilding a text run would drop its characters.
  if (node.isText) return node;

  let childrenChanged = false;
  const rebuilt: PMNode[] = [];
  let childPos = pos + 1;
  node.content.forEach((child) => {
    const next = reidentify(child, childPos, registry, index, deps);
    childPos += child.nodeSize;
    if (next !== child) childrenChanged = true;
    rebuilt.push(next);
  });

  const isBlock = registry.byNodeName.has(node.type.name);
  const repeat = isBlock ? index.repeats.get(pos) : undefined;
  const needsSid = isBlock && (node.attrs.sid === '' || repeat?.sid === true);
  const needsId = isBlock && (node.attrs.id === '' || repeat?.id === true);
  if (!needsSid && !needsId && !childrenChanged) return node;

  let attrs = node.attrs;
  if (needsSid || needsId) {
    const sid = needsSid ? deps.mintBlockSid(index.taken) : String(node.attrs.sid);
    if (needsSid) index.taken.add(sid);
    const id = needsId ? deps.newBlockId() : String(node.attrs.id);
    attrs = { ...node.attrs, sid, id };
  }
  const content = childrenChanged ? Fragment.fromArray(rebuilt) : node.content;
  return node.type.create(attrs, content, node.marks);
}

function blocksTouching(doc: PMNode, ranges: readonly DocRange[]): Set<number> {
  const blocks = new Set<number>();
  for (const range of ranges) {
    const last = Math.min(doc.childCount - 1, childEndingAfter(doc.content, range.to));
    for (let i = childEndingAfter(doc.content, range.from - 1); i <= last; i++) blocks.add(i);
  }
  return blocks;
}

interface Names {
  readonly sids: readonly string[];
  readonly ids: readonly string[];
}

// How often each sid and id occurs, kept for the last document seen and moved to the next one through the top-level blocks that differ.
interface Counts {
  doc: PMNode;
  readonly sids: Map<string, number>;
  readonly ids: Map<string, number>;
  readonly repeatedSids: Set<string>;
  readonly repeatedIds: Set<string>;
}

function namesIn(node: PMNode, registry: BlockRegistry, cache: WeakMap<PMNode, Names>): Names {
  let names = cache.get(node);
  if (names) return names;
  const sids: string[] = [];
  const ids: string[] = [];
  const visit = (current: PMNode) => {
    if (!registry.byNodeName.has(current.type.name)) return;
    const sid: unknown = current.attrs.sid;
    const id: unknown = current.attrs.id;
    if (typeof sid === 'string' && sid !== '') sids.push(sid);
    if (typeof id === 'string' && id !== '') ids.push(id);
  };
  visit(node);
  node.descendants((child) => {
    visit(child);
    return true;
  });
  names = { sids, ids };
  cache.set(node, names);
  return names;
}

function count(counts: Counts, names: Names, sign: 1 | -1): void {
  tally(counts.sids, counts.repeatedSids, names.sids, sign);
  tally(counts.ids, counts.repeatedIds, names.ids, sign);
}

function tally(uses: Map<string, number>, repeated: Set<string>, names: readonly string[], sign: 1 | -1): void {
  for (const name of names) {
    const after = (uses.get(name) ?? 0) + sign;
    if (after <= 0) uses.delete(name);
    else uses.set(name, after);
    if (after >= 2) repeated.add(name);
    else repeated.delete(name);
  }
}

function countsFor(doc: PMNode, last: Counts | null, registry: BlockRegistry, cache: WeakMap<PMNode, Names>): Counts {
  const next = childrenOf(doc);
  if (!last) {
    const counts: Counts = { doc, sids: new Map(), ids: new Map(), repeatedSids: new Set(), repeatedIds: new Set() };
    for (const child of next) count(counts, namesIn(child, registry, cache), 1);
    return counts;
  }
  if (last.doc === doc) return last;
  const prev = childrenOf(last.doc);
  const { from, beforeEnd, afterEnd } = changedChildren(last.doc, doc);
  for (let i = from; i < beforeEnd; i++) count(last, namesIn(prev[i], registry, cache), -1);
  for (let i = from; i < afterEnd; i++) count(last, namesIn(next[i], registry, cache), 1);
  last.doc = doc;
  return last;
}

// The top-level blocks that hold a repeated name. A split leaves both uses in the blocks it changed. Those are
// tried before the whole note.
function blocksRepeating(
  doc: PMNode,
  counts: Counts,
  near: ReadonlySet<number>,
  registry: BlockRegistry,
  cache: WeakMap<PMNode, Names>,
): number[] {
  if (counts.repeatedSids.size === 0 && counts.repeatedIds.size === 0) return [];
  let uses = 0;
  for (const sid of counts.repeatedSids) uses += counts.sids.get(sid) ?? 0;
  for (const id of counts.repeatedIds) uses += counts.ids.get(id) ?? 0;

  const found: number[] = [];
  const look = (i: number): void => {
    const names = namesIn(doc.child(i), registry, cache);
    let held = 0;
    for (const sid of names.sids) if (counts.repeatedSids.has(sid)) held += 1;
    for (const id of names.ids) if (counts.repeatedIds.has(id)) held += 1;
    if (held === 0) return;
    uses -= held;
    found.push(i);
  };
  for (const i of near) look(i);
  if (uses > 0) for (let i = 0; i < doc.childCount && uses > 0; i++) if (!near.has(i)) look(i);
  return found.sort((a, b) => a - b);
}

/**
 * True for the change that only gives blocks their ids. Every position stays valid through it although its mapping
 * moves them.
 */
export function onlyNamesBlocks(tr: Transaction): boolean {
  return tr.getMeta(identityKey) === true;
}

// A split clones attrs so both halves can share a sid and the server would mint a new sid on each save.
export function blockIdentityPlugin(
  registry: BlockRegistry,
  deps: BlockIdentityDeps = defaultDeps,
): Plugin {
  const names = new WeakMap<PMNode, Names>();
  let counts: Counts | null = null;
  return new Plugin({
    key: identityKey,
    appendTransaction(transactions, _oldState, newState) {
      if (!transactions.some((tr) => tr.docChanged)) return null;

      const ranges = changedRanges(transactions);
      if (ranges.length === 0) return null;

      const doc = newState.doc;
      const anonymous = hasAnonymousIn(doc, ranges, registry);
      if (!anonymous && !mayHaveBuiltBlocks(doc, ranges)) return null;

      const known = countsFor(doc, counts, registry, names);
      counts = known;
      const touched = blocksTouching(doc, ranges);
      const repeating = blocksRepeating(doc, known, touched, registry, names);
      if (!anonymous && repeating.length === 0) return null;
      const minted = new Set<string>();
      const index: IdentityIndex = {
        taken: { has: (sid) => known.sids.has(sid) || minted.has(sid), add: (sid) => minted.add(sid) },
        repeats: repeatsIn(doc, repeating, known, registry),
      };
      const tr = newState.tr;

      // Sizes are unchanged so positions stay valid.
      let group: { from: number; to: number; nodes: PMNode[] } | null = null;
      const flush = () => {
        if (group) tr.replaceWith(group.from, group.to, group.nodes);
        group = null;
      };
      // A repeat can sit outside the changed range. Repairing only that range would leave the pair.
      for (const i of [...new Set([...touched, ...repeating])].sort((a, b) => a - b)) {
        const child = doc.child(i);
        const start = childStart(doc.content, i);
        const end = start + child.nodeSize;
        const rebuilt = reidentify(child, start, registry, index, deps);
        if (rebuilt === child) continue;
        if (group && group.to === start) {
          group.to = end;
          group.nodes.push(rebuilt);
        } else {
          flush();
          group = { from: start, to: end, nodes: [rebuilt] };
        }
      }
      flush();
      if (!tr.docChanged) return null;

      // A replaceWith maps a selection inside a rewritten block to the start of the next one so the selection is restored verbatim.
      const selection = newState.selection;
      tr.setSelection(Selection.fromJSON(tr.doc, selection.toJSON()));

      // The second pass finds nothing to change. No loop guard is needed here.
      return tr.setMeta(identityKey, true);
    },
  });
}
