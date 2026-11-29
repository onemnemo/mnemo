import { Plugin, PluginKey, Selection } from 'prosemirror-state';
import { Fragment, type Node as PMNode } from 'prosemirror-model';
import type { BlockRegistry } from '../registry/build';
import { changedRanges, type DocRange } from './invariants';
import { blockSidLength, mintSid } from '../../model/sid';

const identityKey = new PluginKey('notes-block-identity');

export interface BlockIdentityDeps {
  mintBlockSid(taken: ReadonlySet<string>): string;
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
  readonly taken: Set<string>;
  readonly repeats: Map<number, Repeat>;
}

function identityIndex(doc: PMNode, registry: BlockRegistry): IdentityIndex {
  const taken = new Set<string>();
  const ids = new Set<string>();
  const repeats = new Map<number, Repeat>();
  // descendants walks in document order so the first block reached keeps the name.
  doc.descendants((node, pos) => {
    if (!registry.byNodeName.has(node.type.name)) return true;
    const sid: unknown = node.attrs.sid;
    const id: unknown = node.attrs.id;
    const sidTaken = typeof sid === 'string' && sid !== '' && taken.has(sid);
    const idTaken = typeof id === 'string' && id !== '' && ids.has(id);
    if (typeof sid === 'string' && sid !== '') taken.add(sid);
    if (typeof id === 'string' && id !== '') ids.add(id);
    if (sidTaken || idTaken) repeats.set(pos, { sid: sidTaken, id: idTaken });
    return true;
  });
  return { taken, repeats };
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

function touchesRanges(start: number, end: number, ranges: readonly DocRange[]): boolean {
  for (const range of ranges) {
    if (end >= range.from && start <= range.to) return true;
  }
  return false;
}

// A collision can sit outside the changed range so repairing only that range would leave the pair.
function holdsRepeat(start: number, end: number, repeats: ReadonlyMap<number, Repeat>): boolean {
  for (const pos of repeats.keys()) {
    if (pos >= start && pos < end) return true;
  }
  return false;
}

// A split clones attrs so both halves can share a sid and the server would mint a new sid on each save.
export function blockIdentityPlugin(
  registry: BlockRegistry,
  deps: BlockIdentityDeps = defaultDeps,
): Plugin {
  return new Plugin({
    key: identityKey,
    appendTransaction(transactions, _oldState, newState) {
      if (!transactions.some((tr) => tr.docChanged)) return null;

      const ranges = changedRanges(transactions);
      if (ranges.length === 0) return null;

      const doc = newState.doc;
      const anonymous = hasAnonymousIn(doc, ranges, registry);
      if (!anonymous && !mayHaveBuiltBlocks(doc, ranges)) return null;

      const index = identityIndex(doc, registry);
      if (!anonymous && index.repeats.size === 0) return null;
      const tr = newState.tr;

      // Sizes are unchanged so positions stay valid.
      let offset = 0;
      let group: { from: number; to: number; nodes: PMNode[] } | null = null;
      const flush = () => {
        if (group) tr.replaceWith(group.from, group.to, group.nodes);
        group = null;
      };
      for (let i = 0; i < doc.childCount; i++) {
        const child = doc.child(i);
        const start = offset;
        const end = offset + child.nodeSize;
        offset = end;
        if (!touchesRanges(start, end, ranges) && !holdsRepeat(start, end, index.repeats)) {
          flush();
          continue;
        }
        const rebuilt = reidentify(child, start, registry, index, deps);
        if (rebuilt === child) {
          flush();
          continue;
        }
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

      // No self-tag guard is needed since the second pass finds nothing to change.
      return tr;
    },
  });
}
