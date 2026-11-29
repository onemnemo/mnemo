/** Written here rather than taken from prosemirror-gapcursor because every block wraps a line. */

import { Slice, type Node as PMNode, type ResolvedPos } from 'prosemirror-model';
import { Selection, type SelectionBookmark } from 'prosemirror-state';
import type { Mappable } from 'prosemirror-transform';

import { containerBlockNames, lineIsCaretTarget } from '../editor/blocks/shared';

const GAP_CURSOR_ID = 'gapCursor';

export function holdsAnyCaret(node: PMNode): boolean {
  if (lineIsCaretTarget(node.type)) return true;
  let found = false;
  // A caret-less owner hides its own line. Only its block children can supply a caret.
  node.forEach((child) => {
    if (!found && !child.isTextblock && holdsAnyCaret(child)) found = true;
  });
  return found;
}

function offersCaret(parent: PMNode, node: PMNode | null): boolean {
  if (node === null) return false;
  if (node.isTextblock) return lineIsCaretTarget(parent.type);
  return holdsAnyCaret(node);
}

function holdsBlockFlow(parent: PMNode): boolean {
  return lineIsCaretTarget(parent.type) || containerBlockNames.has(parent.type.name);
}

export function gapCursorValid($pos: ResolvedPos): boolean {
  const parent = $pos.parent;
  if (parent.isTextblock || !holdsBlockFlow(parent)) return false;

  const paragraph = parent.type.schema.nodes.paragraph;
  if (!paragraph || !parent.contentMatchAt($pos.index()).matchType(paragraph)) return false;

  const before = $pos.nodeBefore;
  const after = $pos.nodeAfter;
  if (offersCaret(parent, before) || offersCaret(parent, after)) return false;
  return before !== null || after !== null;
}

export function findGapFrom(
  $start: ResolvedPos,
  dir: 1 | -1,
  mustMove: boolean,
): ResolvedPos | null {
  const doc = $start.node(0);
  let pos = $start.pos;
  let skip = mustMove;
  // Each turn steps past a node or climbs a level so the document size bounds the loop.
  for (let guard = 0; guard <= doc.nodeSize; guard++) {
    const $pos = doc.resolve(pos);
    if (!skip && gapCursorValid($pos)) return $pos;
    skip = false;

    const next = dir > 0 ? $pos.nodeAfter : $pos.nodeBefore;
    if (next) {
      if (holdsAnyCaret(next)) return null;
      pos += dir * next.nodeSize;
      continue;
    }
    if ($pos.depth === 0) return null;
    pos = dir > 0 ? $pos.after($pos.depth) : $pos.before($pos.depth);
  }
  return null;
}

export function gapSearchStart($caret: ResolvedPos, dir: 1 | -1): ResolvedPos {
  const doc = $caret.node(0);
  return doc.resolve(dir > 0 ? $caret.after($caret.depth) : $caret.before($caret.depth));
}

/** Lets undo and redo restore a gap as a gap. */
class GapBookmark implements SelectionBookmark {
  private readonly pos: number;

  constructor(pos: number) {
    this.pos = pos;
  }

  map(mapping: Mappable): GapBookmark {
    return new GapBookmark(mapping.map(this.pos));
  }

  resolve(doc: PMNode): Selection {
    const $pos = doc.resolve(this.pos);
    return gapCursorValid($pos) ? new GapCursor($pos) : Selection.near($pos);
  }
}

export class GapCursor extends Selection {
  constructor($pos: ResolvedPos) {
    super($pos, $pos);
  }

  map(doc: PMNode, mapping: Mappable): Selection {
    const $pos = doc.resolve(mapping.map(this.head));
    return gapCursorValid($pos) ? new GapCursor($pos) : Selection.near($pos);
  }

  content(): Slice {
    return Slice.empty;
  }

  eq(other: Selection): boolean {
    return other instanceof GapCursor && other.head === this.head;
  }

  toJSON(): { type: string; pos: number } {
    return { type: GAP_CURSOR_ID, pos: this.head };
  }

  getBookmark(): SelectionBookmark {
    return new GapBookmark(this.anchor);
  }

  static fromJSON(doc: PMNode, json: { pos?: unknown }): GapCursor {
    if (typeof json.pos !== 'number') throw new RangeError('Invalid input for GapCursor.fromJSON');
    return new GapCursor(doc.resolve(json.pos));
  }
}

GapCursor.prototype.visible = false;

// Paste and identity round-trip the selection through JSON. It must be registered.
Selection.jsonID(GAP_CURSOR_ID, GapCursor);
