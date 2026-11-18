/**
 * The block keys: Escape marks the caret's block, Shift+Up and Shift+Down grow or shrink a
 * marked run, Ctrl+Shift+Up and Down move it, Ctrl+D duplicates it.
 *
 * Every chord is a row in the Host's `editor` namespace and is read live, so a rebind
 * takes effect on the next press. A catalog that has not loaded, or a Host that predates a
 * row, falls back to the default below. Delete and Enter on a marked run are the block
 * selection plugin's own and are not rebindable.
 *
 * Shift+Up and Shift+Down answer only while blocks are marked, so text selection keeps
 * its native arrows. Move and duplicate also work from a caret or a text range, on the block
 * or the run of sibling blocks it covers.
 */

import { Plugin, TextSelection, type EditorState } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';
import type { Node as PMNode } from 'prosemirror-model';

import { matchesEvent, parseChord, type ParsedChord } from '@/keybinds/chord';
import { localMatcher, type LocalActionMatcher } from '@/keybinds/local';
import { useKeybindStore } from '@/keybinds/store';
import type { Keybind } from '@/keybinds/types';

import { asOwnUndoStep } from '../history';
import { deepestBlockAt } from '../pipeline/block-locate';
import type { BlockRegistry } from '../registry/build';
import { duplicateBlockRun, locateBlock, moveBlockRun, type BlockLocation } from '../chrome/block-commands';
import { orderedSids, selectableEntries, sidsWithin } from '../../selection/block-selection';
import {
  getBlockSelection,
  keepBlockSelection,
  setBlockSelection,
} from '../../selection/block-selection-plugin';

export const BLOCK_KEY_DEFAULTS = {
  'editor.block.select': 'Escape',
  'editor.block.extendUp': 'Shift+Up',
  'editor.block.extendDown': 'Shift+Down',
  'editor.block.moveUp': 'Primary+Shift+Up',
  'editor.block.moveDown': 'Primary+Shift+Down',
  'editor.block.duplicate': 'Primary+D',
} as const;

export type BlockKeyAction = keyof typeof BLOCK_KEY_DEFAULTS;

const ACTIONS = Object.keys(BLOCK_KEY_DEFAULTS) as BlockKeyAction[];
const PARSED_DEFAULTS = new Map<BlockKeyAction, ParsedChord>(
  ACTIONS.map((action) => [action, parseChord(BLOCK_KEY_DEFAULTS[action])]),
);

function isBlockKeyAction(id: string): id is BlockKeyAction {
  return id in BLOCK_KEY_DEFAULTS;
}

let matcherFor: { source: readonly Keybind[]; match: LocalActionMatcher } | null = null;

/** Which block action a press is, or null. A row the catalog lacks answers to its default chord. */
export function blockKeyAction(event: KeyboardEvent): BlockKeyAction | null {
  const { keybinds, byAction } = useKeybindStore.getState();
  if (matcherFor?.source !== keybinds) matcherFor = { source: keybinds, match: localMatcher(keybinds, 'editor') };
  const hit = matcherFor.match(event);
  if (hit) return isBlockKeyAction(hit.actionId) ? hit.actionId : null;
  for (const action of ACTIONS) {
    if (action in byAction) continue;
    const chord = PARSED_DEFAULTS.get(action);
    if (chord && matchesEvent(chord, event)) return action;
  }
  return null;
}

function unitAt(state: EditorState, registry: BlockRegistry, pos: number): BlockLocation | null {
  const found = deepestBlockAt(state.doc, registry, pos);
  return found ? locateBlock(state, registry, found.pos, String(found.node.attrs.sid ?? '')) : null;
}

export interface Run {
  readonly first: BlockLocation;
  readonly last: BlockLocation;
}

/** The block a caret or a range sits in, or the run of sibling blocks a range covers. */
function caretRun(state: EditorState, registry: BlockRegistry): Run | null {
  const sel = state.selection;
  if (!(sel instanceof TextSelection)) return null;
  const head = unitAt(state, registry, sel.head);
  const anchor = unitAt(state, registry, sel.anchor);
  if (!head || !anchor) return null;
  const [first, last] = anchor.pos <= head.pos ? [anchor, head] : [head, anchor];
  return first.parentPos === last.parentPos ? { first, last } : null;
}

/** What a block key did, for the gutter to say aloud. */
export type BlockKeyNotice = 'movedUp' | 'movedDown' | 'duplicated';

const announcers = new WeakMap<EditorView, (notice: BlockKeyNotice) => void>();

/** Lets the gutter's announcer speak for the keys on `view`. Returns the way to withdraw it. */
export function registerBlockKeyAnnouncer(view: EditorView, speak: (notice: BlockKeyNotice) => void): () => void {
  announcers.set(view, speak);
  return () => {
    if (announcers.get(view) === speak) announcers.delete(view);
  };
}

/** Escape belongs to the sidebar sheet or a peek while one is open. */
function overlayOwnsEscape(): boolean {
  return document.querySelector('[data-edge-shown], [data-peek]') !== null;
}

/** A two-column row stands for its cells: when every one is marked, the row is the unit. */
function liftWhole(
  state: EditorState,
  registry: BlockRegistry,
  unit: BlockLocation,
  selected: ReadonlySet<string>,
): BlockLocation {
  const $pos = state.doc.resolve(unit.pos);
  for (let depth = $pos.depth; depth >= 1; depth--) {
    const node = $pos.node(depth);
    if (node.type.name !== 'twoColumn') continue;
    const pos = $pos.before(depth);
    if (!sidsWithin(state.doc, registry, pos, node).every((sid) => selected.has(sid))) return unit;
    return locateBlock(state, registry, pos, String(node.attrs.sid ?? '')) ?? unit;
  }
  return unit;
}

/** The marked blocks as one run of adjacent siblings, or null when they are not one. */
export function markedRun(state: EditorState, registry: BlockRegistry, selected: ReadonlySet<string>): Run | null {
  const units = new Map<number, BlockLocation>();
  for (const entry of selectableEntries(state.doc, registry)) {
    if (!selected.has(entry.sid)) continue;
    const unit = unitAt(state, registry, entry.pos + 1);
    if (!unit) continue;
    const lifted = liftWhole(state, registry, unit, selected);
    units.set(lifted.pos, lifted);
  }
  const all = [...units.values()].sort((a, b) => a.pos - b.pos);
  const outer = all.filter(
    (unit) => !all.some((other) => other !== unit && unit.pos > other.pos && unit.pos < other.pos + other.node.nodeSize),
  );
  if (outer.length === 0) return null;

  const first = outer[0];
  const siblings: number[] = [];
  let offset = first.parentPos + 1;
  first.parent.forEach((child) => {
    if (registry.byNodeName.has(child.type.name)) siblings.push(offset);
    offset += child.nodeSize;
  });
  const at = siblings.indexOf(first.pos);
  if (at < 0 || !outer.every((unit, i) => siblings[at + i] === unit.pos)) return null;
  return { first, last: outer[outer.length - 1] };
}

function reveal(view: EditorView, pos: number): void {
  const dom = view.nodeDOM(pos);
  if (dom instanceof HTMLElement) dom.scrollIntoView?.({ block: 'nearest' });
}

function selectCaretBlock(view: EditorView, registry: BlockRegistry): boolean {
  const { state } = view;
  const sel = state.selection;
  if (!(sel instanceof TextSelection) || !sel.empty || overlayOwnsEscape()) return false;
  const found = deepestBlockAt(state.doc, registry, sel.head);
  if (!found) return false;
  const leaves = sidsWithin(state.doc, registry, found.pos, found.node);
  if (leaves.length === 0) return false;
  setBlockSelection(view, { selected: new Set(leaves), anchorSid: leaves[0] });
  return true;
}

/** Grows or shrinks the marked run by whole sibling blocks, a list item standing for the children it holds. */
function extendRun(view: EditorView, registry: BlockRegistry, step: 1 | -1): boolean | null {
  const { state } = view;
  const current = getBlockSelection(state);
  const run = markedRun(state, registry, current.selected);
  if (!run) return null;
  const siblings: { pos: number; node: PMNode }[] = [];
  let offset = run.first.parentPos + 1;
  run.first.parent.forEach((child) => {
    if (registry.byNodeName.has(child.type.name)) siblings.push({ pos: offset, node: child });
    offset += child.nodeSize;
  });
  const lo = siblings.findIndex((sibling) => sibling.pos === run.first.pos);
  const hi = siblings.findIndex((sibling) => sibling.pos === run.last.pos);
  if (lo < 0 || hi < 0) return null;
  const anchorEntry =
    current.anchorSid === null
      ? undefined
      : selectableEntries(state.doc, registry).find((entry) => entry.sid === current.anchorSid);
  let anchor = anchorEntry
    ? siblings.findIndex((sibling) => anchorEntry.pos >= sibling.pos && anchorEntry.pos < sibling.pos + sibling.node.nodeSize)
    : -1;
  if (anchor < lo || anchor > hi) anchor = lo;
  const head = anchor === lo && anchor === hi ? anchor : hi - anchor >= anchor - lo ? hi : lo;
  const next = head + step;
  if (next < 0 || next >= siblings.length) return run.first.parentPos >= 0 && run.first.parent.type.name !== 'columnGroup' ? null : true;
  const selected = new Set<string>();
  for (let i = Math.min(anchor, next); i <= Math.max(anchor, next); i++) {
    for (const sid of sidsWithin(state.doc, registry, siblings[i].pos, siblings[i].node)) selected.add(sid);
  }
  const anchorSibling = siblings[anchor];
  const anchorSid = sidsWithin(state.doc, registry, anchorSibling.pos, anchorSibling.node)[0] ?? current.anchorSid;
  setBlockSelection(view, { selected, anchorSid });
  reveal(view, siblings[next].pos);
  return true;
}

function extendSelection(view: EditorView, registry: BlockRegistry, step: 1 | -1): boolean {
  const { state } = view;
  const current = getBlockSelection(state);
  const byRun = extendRun(view, registry, step);
  if (byRun !== null) return byRun;
  const order = orderedSids(state.doc, registry);
  const marked = [...current.selected].map((sid) => order.indexOf(sid)).filter((index) => index >= 0);
  if (marked.length === 0) return false;
  const lo = Math.min(...marked);
  const hi = Math.max(...marked);
  let anchor = current.anchorSid === null ? -1 : order.indexOf(current.anchorSid);
  if (anchor < lo || anchor > hi) anchor = lo;
  const head = anchor === lo && anchor === hi ? anchor : hi - anchor >= anchor - lo ? hi : lo;
  const next = head + step;
  if (next < 0 || next >= order.length) return true;
  const from = Math.min(anchor, next);
  const to = Math.max(anchor, next);
  setBlockSelection(view, { selected: new Set(order.slice(from, to + 1)), anchorSid: order[anchor] });
  const entry = selectableEntries(state.doc, registry).find((candidate) => candidate.sid === order[next]);
  if (entry) reveal(view, entry.pos);
  return true;
}

/** The run a move or a duplicate acts on, and whether it came from marked blocks. */
function targetRun(state: EditorState, registry: BlockRegistry): { run: Run | null; marked: boolean } | null {
  const selected = getBlockSelection(state).selected;
  if (selected.size > 0) return { run: markedRun(state, registry, selected), marked: true };
  const run = caretRun(state, registry);
  return run ? { run, marked: false } : null;
}

function moveRun(view: EditorView, registry: BlockRegistry, direction: 'up' | 'down'): boolean {
  const { state } = view;
  const target = targetRun(state, registry);
  if (!target) return false;
  if (!target.run) return true;
  const moved = moveBlockRun(state, target.run.first, target.run.last, direction);
  if (!moved) return true;
  const { tr, start } = moved;
  if (target.marked) {
    keepBlockSelection(tr, getBlockSelection(state));
  } else {
    const sel = state.selection;
    const origin = target.run.first.pos;
    tr.setSelection(TextSelection.create(tr.doc, start + (sel.anchor - origin), start + (sel.head - origin)));
  }
  view.dispatch(asOwnUndoStep(tr));
  reveal(view, start);
  announcers.get(view)?.(direction === 'up' ? 'movedUp' : 'movedDown');
  return true;
}

function duplicateRun(view: EditorView, registry: BlockRegistry): boolean {
  const { state } = view;
  const target = targetRun(state, registry);
  if (!target) return false;
  if (!target.run) return true;
  const { first, last } = target.run;
  view.dispatch(asOwnUndoStep(duplicateBlockRun(state, first, last)));
  announcers.get(view)?.('duplicated');
  if (!target.marked) return true;

  // The copies take the mark, so the next press stacks another and Delete removes the copy.
  const doc = view.state.doc;
  const copiesAt = last.pos + last.node.nodeSize;
  const copiesEnd = copiesAt + (copiesAt - first.pos);
  const leaves: string[] = [];
  for (let pos = copiesAt; pos < copiesEnd; ) {
    const node: PMNode | null = doc.nodeAt(pos);
    if (!node) break;
    leaves.push(...sidsWithin(doc, registry, pos, node));
    pos += node.nodeSize;
  }
  if (leaves.length > 0) setBlockSelection(view, { selected: new Set(leaves), anchorSid: leaves[0] });
  reveal(view, copiesAt);
  return true;
}

/**
 * The block keys as one plugin.
 *
 * Mounted below find, script mode and the text-range collapse, because Escape on a bare
 * caret is the last thing it can mean: each of those answers its own Escape first.
 */
export function blockKeysPlugin(registry: BlockRegistry): Plugin {
  return new Plugin({
    props: {
      handleKeyDown(view, event) {
        if (event.isComposing) return false;
        const action = blockKeyAction(event);
        if (!action) return false;
        const marked = getBlockSelection(view.state).selected.size > 0;
        switch (action) {
          case 'editor.block.select':
            return !marked && selectCaretBlock(view, registry);
          case 'editor.block.extendUp':
            return marked && extendSelection(view, registry, -1);
          case 'editor.block.extendDown':
            return marked && extendSelection(view, registry, 1);
          case 'editor.block.moveUp':
            return moveRun(view, registry, 'up');
          case 'editor.block.moveDown':
            return moveRun(view, registry, 'down');
          case 'editor.block.duplicate':
            return duplicateRun(view, registry);
        }
      },
    },
  });
}
