import type { EditorState } from 'prosemirror-state';
import { blockContext } from '../commands/caret-block';

// Stands in for an inline atom so string offsets and document positions agree.
const ATOM = '\ufffc';

const OPENING_BRACKETS = new Set(['(', '[', '{']);

export interface TokenReader {
  readonly trigger: string;
  // The palette ends the token at a space because LaTeX names never hold one.
  readonly spaces: boolean;
  // Set for a menu of blocks because a table cell holds only text.
  readonly skipsTableCells?: boolean;
}

export interface TriggerToken {
  readonly from: number;
  readonly to: number;
  readonly query: string;
}

function isBoundary(char: string): boolean {
  return char === ATOM || OPENING_BRACKETS.has(char) || /\s/u.test(char);
}

// The last trigger wins so the token being typed is read.
function tokenStart(before: string, trigger: string): number {
  for (let i = before.length - 1; i >= 0; i--) {
    if (before[i] === trigger && (i === 0 || isBoundary(before[i - 1]!))) return i;
  }
  return -1;
}

export function readToken(state: EditorState, reader: TokenReader, at?: number): TriggerToken | null {
  if (!state.selection.empty) return null;
  const ctx = blockContext(state);
  if (!ctx || ctx.line.type.spec.code === true) return null;
  if (reader.skipsTableCells && ctx.block.type.name === 'tableCell') return null;

  const { $from } = state.selection;
  const marks = state.storedMarks ?? $from.marks();
  if (marks.some((mark) => mark.type.name === 'codeMark')) return null;
  const lineStart = $from.start();
  const before = ctx.line.textBetween(0, ctx.offset, undefined, ATOM);

  const start = at === undefined ? tokenStart(before, reader.trigger) : at - lineStart;
  if (start < 0 || start >= before.length) return null;
  if (before[start] !== reader.trigger) return null;
  if (start > 0 && !isBoundary(before[start - 1]!)) return null;

  const query = before.slice(start + 1);
  if (query.includes(ATOM)) return null;
  if (!reader.spaces && /\s/u.test(query)) return null;

  return { from: lineStart + start, to: $from.pos, query };
}
