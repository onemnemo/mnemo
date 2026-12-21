// Each builder returns one transaction so each action is one undo step and one save.

import { TextSelection, type EditorState, type Transaction } from 'prosemirror-state';
import type { Node as PMNode } from 'prosemirror-model';

import type { IconName } from '@/components/icon/icon-registry';

import { isListItem } from '../blocks/shared';
import { indentTransaction, outdentTransaction } from '../commands/list-nesting';
import type { DatabaseCopies } from '../commands/database-change';
import { convertBlockType } from '../commands/structure';
import type { BlockRegistry } from '../registry/build';
import { walkBlocks } from '../projection/document';

export interface SiblingRef {
  readonly pos: number;
  readonly node: PMNode;
}

export interface BlockLocation {
  readonly pos: number;
  readonly node: PMNode;
  readonly parentPos: number;
  readonly parent: PMNode;
  readonly prev: SiblingRef | null;
  readonly next: SiblingRef | null;
}

export function locateBlock(
  state: EditorState,
  registry: BlockRegistry,
  pos: number,
  sid: string,
): BlockLocation | null {
  const doc = state.doc;

  let at: { pos: number; node: PMNode } | null = null;
  const direct = pos >= 0 && pos <= doc.content.size ? doc.nodeAt(pos) : null;
  if (direct && registry.byNodeName.has(direct.type.name) && (sid === '' || String(direct.attrs.sid) === sid)) {
    at = { pos, node: direct };
  } else if (sid !== '') {
    const entry = walkBlocks(doc, registry).find((candidate) => candidate.sid === sid);
    if (entry) at = { pos: entry.pos, node: entry.node };
  }
  if (!at) return null;
  const located = at;

  const $pos = doc.resolve(located.pos);
  const parent = $pos.depth === 0 ? doc : $pos.node($pos.depth);
  const parentPos = $pos.depth === 0 ? -1 : $pos.before($pos.depth);

  // The nearest block siblings, found from the block's own index to avoid walking a long note.
  let prev: SiblingRef | null = null;
  let next: SiblingRef | null = null;
  const index = $pos.index($pos.depth);
  let before = located.pos;
  for (let i = index - 1; i >= 0; i--) {
    const child = parent.child(i);
    before -= child.nodeSize;
    if (registry.byNodeName.has(child.type.name)) {
      prev = { pos: before, node: child };
      break;
    }
  }
  let after = located.pos + located.node.nodeSize;
  for (let i = index + 1; i < parent.childCount; i++) {
    const child = parent.child(i);
    if (registry.byNodeName.has(child.type.name)) {
      next = { pos: after, node: child };
      break;
    }
    after += child.nodeSize;
  }

  return { pos: located.pos, node: located.node, parentPos, parent, prev, next };
}

const CONVERTIBLE = new Set([
  'paragraph',
  'heading',
  'quote',
  'bulletItem',
  'numberedItem',
  'checklistItem',
  'codeBlock',
]);

export function canTurnInto(node: PMNode): boolean {
  return CONVERTIBLE.has(node.type.name);
}

export interface TurnIntoOption {
  readonly id: string;
  readonly labelKey: string;
  readonly icon: IconName;
  /** Menus draw a separator where the group changes. */
  readonly group: 'text' | 'heading' | 'list' | 'other';
  readonly nodeName: string;
  readonly attrs?: Record<string, unknown>;
}

export const TURN_INTO_OPTIONS: readonly TurnIntoOption[] = [
  { id: 'text', labelKey: 'Text', icon: 'notes/text', group: 'text', nodeName: 'paragraph' },
  { id: 'heading1', labelKey: 'Heading1', icon: 'notes/heading-1', group: 'heading', nodeName: 'heading', attrs: { level: 1 } },
  { id: 'heading2', labelKey: 'Heading2', icon: 'notes/heading-2', group: 'heading', nodeName: 'heading', attrs: { level: 2 } },
  { id: 'heading3', labelKey: 'Heading3', icon: 'notes/heading-3', group: 'heading', nodeName: 'heading', attrs: { level: 3 } },
  { id: 'bullet', labelKey: 'BulletList', icon: 'notes/bullet-list', group: 'list', nodeName: 'bulletItem' },
  { id: 'numbered', labelKey: 'NumberedList', icon: 'notes/numbered-list', group: 'list', nodeName: 'numberedItem' },
  { id: 'checklist', labelKey: 'Checklist', icon: 'notes/todo', group: 'list', nodeName: 'checklistItem' },
  { id: 'quote', labelKey: 'Quote', icon: 'notes/quote', group: 'other', nodeName: 'quote' },
  { id: 'code', labelKey: 'Code', icon: 'notes/code', group: 'other', nodeName: 'codeBlock' },
];

export function isCurrentType(node: PMNode, option: TurnIntoOption): boolean {
  if (node.type.name !== option.nodeName) return false;
  const level = option.attrs?.level;
  return level == null || node.attrs.level === level;
}

/** The sibling precedes the deleted range so its position needs no mapping. */
export function moveBlockUp(state: EditorState, loc: BlockLocation): Transaction | null {
  if (!loc.prev) return null;
  const tr = state.tr.delete(loc.pos, loc.pos + loc.node.nodeSize);
  return tr.insert(loc.prev.pos, loc.node);
}

/** After the deletion the sibling has shifted up by the removed size. */
export function moveBlockDown(state: EditorState, loc: BlockLocation): Transaction | null {
  if (!loc.next) return null;
  const tr = state.tr.delete(loc.pos, loc.pos + loc.node.nodeSize);
  return tr.insert(loc.next.pos - loc.node.nodeSize + loc.next.node.nodeSize, loc.node);
}

/** `start` is where the run begins afterwards so a caller can put the caret back. */
export function moveBlockRun(
  state: EditorState,
  first: BlockLocation,
  last: BlockLocation,
  direction: 'up' | 'down',
): { tr: Transaction; start: number } | null {
  const sibling = direction === 'up' ? first.prev : last.next;
  if (!sibling) return null;
  const from = first.pos;
  const to = last.pos + last.node.nodeSize;
  const run = state.doc.slice(from, to).content;
  const tr = state.tr.delete(from, to);
  const start = direction === 'up' ? sibling.pos : sibling.pos + sibling.node.nodeSize - (to - from);
  tr.insert(start, run);
  return { tr, start };
}

/** The same move as Tab so the menu and the keyboard agree. */
export function indentBlock(state: EditorState, loc: BlockLocation): Transaction | null {
  return indentTransaction(state, loc.pos, loc.node);
}

export function outdentBlock(state: EditorState, loc: BlockLocation): Transaction | null {
  return outdentTransaction(state, loc.pos, loc.node);
}

export function canIndent(loc: BlockLocation): boolean {
  return isListItem(loc.node) && loc.prev !== null && isListItem(loc.prev.node);
}

export function canOutdent(loc: BlockLocation): boolean {
  return isListItem(loc.parent);
}

/** Cleared so the identity plugin mints a new one for each block. A copied database takes its original's place. */
function withFreshIdentity(node: PMNode, copies?: DatabaseCopies): PMNode {
  // Text nodes have no identity and cannot be rebuilt through type.create.
  if (node.isText) return node;
  const carriesIdentity = 'sid' in node.attrs && 'id' in node.attrs;
  const copy = node.type.name === 'database' ? copies?.get(String(node.attrs.databaseId)) : undefined;
  const attrs = {
    ...node.attrs,
    ...(carriesIdentity ? { id: '', sid: '' } : {}),
    ...(copy === undefined ? {} : { databaseId: copy }),
  };
  if (node.content.childCount === 0) return node.type.create(attrs, null, node.marks);
  const children: PMNode[] = [];
  node.content.forEach((child) => children.push(withFreshIdentity(child, copies)));
  return node.type.create(attrs, children, node.marks);
}

/** Two blocks must never share a sid. */
export function duplicateBlock(state: EditorState, loc: BlockLocation, copies?: DatabaseCopies): Transaction {
  const { pos, node } = loc;
  return state.tr.insert(pos + node.nodeSize, withFreshIdentity(node, copies));
}

export function duplicateBlockRun(
  state: EditorState,
  first: BlockLocation,
  last: BlockLocation,
  databases?: DatabaseCopies,
): Transaction {
  const end = last.pos + last.node.nodeSize;
  const copies: PMNode[] = [];
  state.doc.slice(first.pos, end).content.forEach((node) => copies.push(withFreshIdentity(node, databases)));
  return state.tr.insert(end, copies);
}

/** A two-column holds only its columns so the paragraph climbs to an ancestor that can take one. */
export function insertBlockBelow(state: EditorState, loc: BlockLocation): Transaction | null {
  const paragraph = state.schema.nodes.paragraph;
  const filled = paragraph?.createAndFill();
  if (!filled) return null;
  let at = loc.pos + loc.node.nodeSize;
  let $at = state.doc.resolve(at);
  while ($at.depth > 0 && !$at.parent.canReplaceWith($at.index(), $at.index(), paragraph)) {
    at = $at.after($at.depth);
    $at = state.doc.resolve(at);
  }
  const tr = state.tr.insert(at, filled);
  tr.setSelection(TextSelection.near(tr.doc.resolve(at + 1)));
  return tr;
}

/** A cell's last block may be deleted because the repair reseeds the cell. */
export function deleteBlock(state: EditorState, loc: BlockLocation): Transaction | null {
  if (loc.parentPos < 0 && state.doc.childCount <= 1) return null;
  const { pos, node } = loc;
  return state.tr.delete(pos, pos + node.nodeSize);
}

export function turnInto(state: EditorState, loc: BlockLocation, option: TurnIntoOption): Transaction | null {
  const type = state.schema.nodes[option.nodeName];
  if (!type) return null;
  if (isCurrentType(loc.node, option)) return null;
  return convertBlockType(state.tr, loc.pos, loc.node, type, { attrs: option.attrs });
}
