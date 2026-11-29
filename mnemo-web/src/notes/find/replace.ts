import type { EditorState, Transaction } from 'prosemirror-state';
import { asOwnUndoStep } from '../editor/history/boundaries';
import type { BlockRegistry } from '../editor/registry/build';
import { projectionOf, searchDocument, type FindMatch, type FindOptions } from './search';

export interface ReplaceAllResult {
  readonly tr: Transaction;
  readonly count: number;
}

interface Replacement extends FindMatch {
  readonly replacement: string;
}

function writeTextRange(
  tr: Transaction,
  state: EditorState,
  from: number,
  to: number,
  replacement: string,
): void {
  if (replacement.length === 0) {
    tr.delete(from, to);
    return;
  }
  // Schema.text throws on an empty string so the delete branch above handles that case.
  const marks = state.doc.resolve(from).marks();
  tr.replaceWith(from, to, state.schema.text(replacement, marks));
}

// Descending order so an earlier replacement does not shift a later offset.
function writeEquationMatches(
  tr: Transaction,
  state: EditorState,
  blockPos: number,
  matches: readonly Replacement[],
): boolean {
  const node = state.doc.nodeAt(blockPos);
  if (!node || node.type.name !== 'equationBlock') return false;

  let latex = String(node.attrs.latex ?? '');
  const descending = [...matches].sort((a, b) => b.localRange.start - a.localRange.start);
  for (const match of descending) {
    const { start, length } = match.localRange;
    if (latex.slice(start, start + length) !== match.exactText) return false;
    latex = latex.slice(0, start) + match.replacement + latex.slice(start + length);
  }
  tr.setNodeMarkup(blockPos, undefined, { ...node.attrs, latex });
  return true;
}

export function buildReplaceOne(
  state: EditorState,
  match: FindMatch,
  replacement: string,
): Transaction | null {
  const tr = state.tr;

  if (match.backing === 'attr') {
    if (!writeEquationMatches(tr, state, match.blockPos, [{ ...match, replacement }])) return null;
  } else {
    if (match.from >= match.to || match.to > state.doc.content.size) return null;
    if (state.doc.textBetween(match.from, match.to) !== match.exactText) return null;
    writeTextRange(tr, state, match.from, match.to, replacement);
  }

  if (!tr.docChanged) return null;
  return asOwnUndoStep(tr);
}

export function buildReplaceAll(
  state: EditorState,
  registry: BlockRegistry,
  query: string,
  options: FindOptions,
  replacement: string,
): ReplaceAllResult | null {
  const projection = projectionOf(state.doc, registry);
  const matches = searchDocument(projection, query, options, state.doc);
  if (matches.length === 0) return null;

  const tr = state.tr;

  const textMatches = matches.filter((match) => match.backing === 'text');
  const attrByBlock = new Map<number, FindMatch[]>();
  for (const match of matches) {
    if (match.backing !== 'attr') continue;
    const group = attrByBlock.get(match.blockPos) ?? [];
    group.push(match);
    attrByBlock.set(match.blockPos, group);
  }

  let count = 0;

  // Text edits descend by position so earlier positions stay valid.
  const descending = [...textMatches].sort((a, b) => b.from - a.from);
  for (const match of descending) {
    if (state.doc.textBetween(match.from, match.to) !== match.exactText) continue;
    writeTextRange(tr, state, match.from, match.to, replacement);
    count += 1;
  }

  for (const [blockPos, group] of attrByBlock) {
    if (writeEquationMatches(tr, state, blockPos, group.map((m) => ({ ...m, replacement })))) {
      count += group.length;
    }
  }

  if (!tr.docChanged) return null;
  return { tr: asOwnUndoStep(tr), count };
}
