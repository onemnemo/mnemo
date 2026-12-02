import { Fragment, Mark, type Node as PMNode, type NodeType } from 'prosemirror-model';
import { TextSelection, type Command, type Transaction } from 'prosemirror-state';
import { keymap } from 'prosemirror-keymap';
import { chainCommands } from 'prosemirror-commands';
import type { Plugin } from 'prosemirror-state';
import { atomProjector, blockChildrenOf, containerBlockNames, isListItem, lineIsCaretTarget, lineOf } from '../blocks/shared';
import { inlineModules } from '../schema/inlines';
import { storedListStart, withListStart } from '../blocks/list-start';
import { asOwnUndoStep } from '../history';
import { blockContext, blockContextAt, type BlockContext } from './caret-block';
import { toggleChecklistItem } from './checklist';
import { isNested, outdentTransaction } from './list-nesting';
import { buildCrossBlockDelete } from './range-delete';
import { backspaceAtCellStart, cellStartContext } from './two-column';
import { escapeLastBlock } from './document-end';

export { blockContext, blockContextAt, type BlockContext } from './caret-block';

// Legacy empty paragraphs can still hold this sentinel.
const ZERO_WIDTH_SPACE = String.fromCharCode(0x200b);

export function isVisuallyEmpty(text: string): boolean {
  return text.split(ZERO_WIDTH_SPACE).join('').trim() === '';
}

export function isContentVisuallyEmpty(content: Fragment): boolean {
  if (hasInlineAtom(content)) return false;
  return isVisuallyEmpty(content.textBetween(0, content.size));
}

// A non-text node breaks the match between text offsets and positions.
export function hasInlineAtom(content: Fragment): boolean {
  let found = false;
  content.forEach((child) => {
    if (!child.isText) found = true;
  });
  return found;
}

function dispatchStructural(
  tr: Transaction,
  dispatch?: (tr: Transaction) => void,
): true {
  if (dispatch) dispatch(asOwnUndoStep(tr));
  return true;
}

// Type conversion keeps id, sid, order and meta. An AI-named sid still points at its block.
function commonAttrs(node: PMNode): Record<string, unknown> {
  return {
    id: node.attrs.id,
    sid: node.attrs.sid,
    order: node.attrs.order,
    meta: node.attrs.meta,
  };
}

// It reads the content expression. A new source type then needs no change here.
function lineTypeFor(type: NodeType): NodeType {
  const { codeLine, line } = type.schema.nodes;
  return type.contentMatch.matchType(codeLine) ? codeLine : line;
}

// New blocks get an empty sid. Only the document authority mints one on commit.
function emptyTextBlock(schema: NodeType['schema']): PMNode {
  return schema.nodes.paragraph.create(null, schema.nodes.line.create());
}

const projectAtom = atomProjector(inlineModules);

// The saved source is the line text and an atom has none, so it becomes its source text here.
export function asCodeLineContent(content: Fragment): Fragment {
  const out: PMNode[] = [];
  content.forEach((child) => {
    if (child.isText) {
      out.push(child.mark(Mark.none));
      return;
    }
    const text = projectAtom(child);
    if (text.length > 0) out.push(child.type.schema.text(text));
  });
  return Fragment.fromArray(out);
}

// A codeLine cannot hold a line so a rebuild happens only when the line kind changes.
// Leaving a heading also strips the bold it forced since only this command knows which bold that is.
export function convertBlockType(
  tr: Transaction,
  pos: number,
  node: PMNode,
  targetType: NodeType,
  opts: { attrs?: Record<string, unknown>; content?: 'preserve' | 'clear' } = {},
): Transaction {
  const schema = targetType.schema;
  const attrs = { ...commonAttrs(node), ...(opts.attrs ?? {}) };
  // Only a run's first item stores a list start.
  if (node.type !== targetType && storedListStart(attrs.meta) !== null) {
    attrs.meta = withListStart(attrs.meta, null);
  }
  const targetLine = lineTypeFor(targetType);
  const oldLine = lineOf(node);
  const preserve = (opts.content ?? 'preserve') === 'preserve';
  const leavingHeading = node.type.name === 'heading' && targetType.name !== 'heading';
  const children = blockChildrenOf(node);
  // A target that holds no block children (a database) cannot keep the block's own, so they stay
  // beside it, in order, rather than being dropped.
  const holdsChildren =
    children.length === 0 ||
    (targetType.contentMatch.matchType(targetLine)?.matchFragment(Fragment.fromArray(children))?.validEnd ?? false);
  const sameLineKind = oldLine != null && oldLine.type === targetLine;

  if (sameLineKind && preserve && holdsChildren) {
    tr.setNodeMarkup(pos, targetType, attrs);
    if (leavingHeading) {
      const strong = schema.marks.strong;
      const size = oldLine!.content.size;
      if (strong && size > 0) tr.removeMark(pos + 2, pos + 2 + size, strong);
    }
    return tr;
  }

  let lineContent: Fragment | null = null;
  if (preserve && oldLine) {
    lineContent =
      targetLine === schema.nodes.codeLine ? asCodeLineContent(oldLine.content) : oldLine.content;
  }
  const newLine = targetLine.create(null, lineContent);
  const rebuilt = targetType.create(attrs, holdsChildren ? [newLine, ...children] : [newLine]);
  tr.replaceWith(pos, pos + node.nodeSize, holdsChildren ? rebuilt : [rebuilt, ...children]);
  return tr;
}

// A caret where nothing is drawn cannot be seen so an empty block is added below.
export function landCaretAfterConversion(tr: Transaction, pos: number): Transaction {
  const block = tr.doc.nodeAt(pos);
  if (block && lineIsCaretTarget(block.type)) {
    return tr.setSelection(TextSelection.create(tr.doc, pos + 2));
  }
  const below = pos + (block?.nodeSize ?? 0);
  const next = tr.doc.resolve(below).nodeAfter;
  if (!next || !lineIsCaretTarget(next.type)) {
    tr.insert(below, emptyTextBlock(tr.doc.type.schema));
  }
  return tr.setSelection(TextSelection.create(tr.doc, below + 2));
}

export const insertSoftBreak: Command = (state, dispatch) => {
  // Over a node selection the insert would replace the block.
  if (!(state.selection instanceof TextSelection)) return false;

  // The generic replace cannot handle a range across blocks.
  const cross = buildCrossBlockDelete(state);
  if (cross) {
    const tr = cross.tr;
    tr.insertText('\n', tr.selection.from);
    return dispatchStructural(tr.scrollIntoView(), dispatch);
  }

  const { from, to } = state.selection;
  if (dispatch) dispatch(state.tr.insertText('\n', from, to).scrollIntoView());
  return true;
};

function visualLineBounds(text: string, caret: number): { start: number; endExcl: number } {
  const start = caret === 0 ? 0 : text.lastIndexOf('\n', caret - 1) + 1;
  const nl = text.indexOf('\n', start);
  return { start, endExcl: nl < 0 ? text.length : nl };
}

function caretOnBlankVisualLine(text: string, caret: number): boolean {
  const { start, endExcl } = visualLineBounds(text, caret);
  return isVisuallyEmpty(text.slice(start, endExcl));
}

function softWrapsOnEnter(block: PMNode): boolean {
  return block.type.spec.softWrapEnter === true;
}

function splitAtBlankLine(
  state: Parameters<Command>[0],
  ctx: BlockContext,
  dispatch?: (tr: Transaction) => void,
): boolean {
  const { block, blockPos, line, offset } = ctx;
  const text = line.textContent;
  const { start, endExcl } = visualLineBounds(text, offset);

  // Breaks before the blank line belong to neither side.
  let bodyEnd = start;
  while (bodyEnd > 0 && (text[bodyEnd - 1] === '\n' || text[bodyEnd - 1] === '\r')) bodyEnd--;

  let tailStart = endExcl;
  if (text[tailStart] === '\r' && text[tailStart + 1] === '\n') tailStart += 2;
  else if (text[tailStart] === '\n' || text[tailStart] === '\r') tailStart += 1;
  while (text[tailStart] === '\r' || text[tailStart] === '\n') tailStart++;

  // Prose has no atoms here. Text offsets therefore match content positions.
  const bodyContent = line.content.cut(0, Math.min(bodyEnd, line.content.size));
  const tailContent = line.content.cut(Math.min(tailStart, line.content.size));

  const schema = state.schema;
  const lineContentStart = blockPos + 2;
  const lineContentEnd = lineContentStart + line.content.size;
  const blockEnd = blockPos + block.nodeSize;

  const tr = state.tr;
  tr.replaceWith(lineContentStart, lineContentEnd, bodyContent);
  const insertAt = blockEnd - (line.content.size - bodyContent.size);
  const below = schema.nodes.paragraph.create(null, schema.nodes.line.create(null, tailContent));
  tr.insert(insertAt, below);
  tr.setSelection(TextSelection.create(tr.doc, insertAt + 2));
  return dispatchStructural(tr.scrollIntoView(), dispatch);
}

// An inline atom counts as one character.
function breakAtEnd(content: Fragment): number {
  const tail = content.textBetween(Math.max(0, content.size - 2), content.size, undefined, '.');
  if (tail.endsWith('\r\n')) return 2;
  const last = tail.slice(-1);
  return last === '\n' || last === '\r' ? 1 : 0;
}

function breakAtStart(content: Fragment): number {
  const head = content.textBetween(0, Math.min(2, content.size), undefined, '.');
  if (head.startsWith('\r\n')) return 2;
  const first = head.slice(0, 1);
  return first === '\n' || first === '\r' ? 1 : 0;
}

// Enter at the top of a numbered item must keep the run in one list so both ends use this.
function splitSiblingType(block: PMNode): NodeType {
  return isListItem(block) ? block.type : block.type.schema.nodes.paragraph;
}

// A line separator at the split point is dropped since it would show as a blank line.
function splitAtCaret(tr: Transaction, ctx: BlockContext): Transaction {
  const { block, blockPos, line, offset } = ctx;
  const schema = block.type.schema;
  let before = line.content.cut(0, offset);
  let after = line.content.cut(offset);
  const trailing = breakAtEnd(before);
  if (trailing > 0) before = before.cut(0, before.size - trailing);
  else after = after.cut(breakAtStart(after));

  const belowType = splitSiblingType(block);
  const lineContentStart = blockPos + 2;
  const lineContentEnd = lineContentStart + line.content.size;
  const blockEnd = blockPos + block.nodeSize;

  tr.replaceWith(lineContentStart, lineContentEnd, before);
  // A nested list takes the new block at its head right after the line.
  const insertAt =
    blockChildrenOf(block).length > 0
      ? lineContentStart + before.size + 1
      : blockEnd - (line.content.size - before.size);
  tr.insert(insertAt, belowType.create(null, schema.nodes.line.create(null, after)));
  return tr.setSelection(TextSelection.create(tr.doc, insertAt + 2));
}

// The caret gestures are not applied afterwards since they would read a block the range just emptied.
function splitOverRange(
  state: Parameters<Command>[0],
  dispatch?: (tr: Transaction) => void,
): boolean {
  const cross = buildCrossBlockDelete(state);
  if (cross && !cross.joined) return dispatchStructural(cross.tr.scrollIntoView(), dispatch);
  const tr = cross ? cross.tr : state.tr.deleteSelection();
  const ctx = blockContextAt(tr.selection.$from);
  if (!ctx) return false;
  if (containerBlockNames.has(ctx.block.type.name)) return true;

  if (
    ctx.block.type.name === 'tableCell' ||
    softWrapsOnEnter(ctx.block) ||
    ctx.line.type.name === 'codeLine'
  ) {
    tr.insertText('\n', tr.selection.from);
    return dispatchStructural(tr.scrollIntoView(), dispatch);
  }

  splitAtCaret(tr, ctx);
  return dispatchStructural(tr.scrollIntoView(), dispatch);
}

export const splitBlock: Command = (state, dispatch) => {
  const sel = state.selection;
  if (!(sel instanceof TextSelection)) return false;
  if (!sel.empty) return splitOverRange(state, dispatch);
  const ctx = blockContext(state);
  if (!ctx) return false;

  const { block, blockPos, line, offset } = ctx;
  const schema = state.schema;

  if (containerBlockNames.has(block.type.name)) return true;

  // A split would insert a block the row cannot hold.
  if (block.type.name === 'tableCell') return insertSoftBreak(state, dispatch);

  if (line.type.name === 'codeLine') return insertSoftBreak(state, dispatch);

  const blank = isContentVisuallyEmpty(line.content);

  if (softWrapsOnEnter(block)) {
    // The blank-line split uses text offsets so a line with an atom soft-wraps instead.
    if (!hasInlineAtom(line.content) && caretOnBlankVisualLine(line.textContent, offset)) {
      return splitAtBlankLine(state, ctx, dispatch);
    }
    return insertSoftBreak(state, dispatch);
  }

  if (isListItem(block) && blank) {
    if (isNested(state, blockPos)) {
      const lifted = outdentTransaction(state, blockPos, block);
      if (lifted) {
        // The lifted item opens past its parent's closing token.
        lifted.setSelection(TextSelection.create(lifted.doc, blockPos + 3));
        return dispatchStructural(lifted.scrollIntoView(), dispatch);
      }
    }
    const tr = convertBlockType(state.tr, blockPos, block, schema.nodes.paragraph, {
      content: 'clear',
    });
    return dispatchStructural(
      tr.setSelection(TextSelection.create(tr.doc, blockPos + 2)).scrollIntoView(),
      dispatch,
    );
  }

  const atLogicalStart =
    offset === 0 || (offset === 1 && line.textContent.charCodeAt(0) === 0x200b);
  if (atLogicalStart && !blank) {
    const above = splitSiblingType(block).create(null, schema.nodes.line.create());
    const tr = state.tr.insert(blockPos, above);
    tr.setSelection(TextSelection.create(tr.doc, blockPos + above.nodeSize + 2));
    return dispatchStructural(tr.scrollIntoView(), dispatch);
  }

  return dispatchStructural(splitAtCaret(state.tr, ctx).scrollIntoView(), dispatch);
};

export function precedingLineBlock(doc: PMNode, blockPos: number): { node: PMNode; pos: number } | null {
  const $block = doc.resolve(blockPos);
  const before = $block.nodeBefore;
  if (before && !before.isTextblock) {
    let node = before;
    let pos = blockPos - before.nodeSize;
    for (;;) {
      if (containerBlockNames.has(node.type.name)) break;
      const children = blockChildrenOf(node);
      const last = children[children.length - 1];
      if (!last) break;
      pos = pos + node.nodeSize - 1 - last.nodeSize;
      node = last;
    }
    return { node, pos };
  }
  if ($block.depth >= 1 && !containerBlockNames.has($block.parent.type.name)) {
    return { node: $block.parent, pos: $block.before($block.depth) };
  }
  return null;
}

export function followingLineBlock(doc: PMNode, ctx: BlockContext): { node: PMNode; pos: number } | null {
  const children = blockChildrenOf(ctx.block);
  if (children.length > 0) return { node: children[0], pos: ctx.blockPos + 1 + ctx.line.nodeSize };
  let pos = ctx.blockPos;
  let node = ctx.block;
  for (;;) {
    const afterPos = pos + node.nodeSize;
    const $after = doc.resolve(afterPos);
    const next = $after.nodeAfter;
    if (next) return { node: next, pos: afterPos };
    if ($after.depth < 1 || !isListItem($after.parent)) return null;
    node = $after.parent;
    pos = $after.before($after.depth);
  }
}

function deleteEmptyBlock(
  state: Parameters<Command>[0],
  ctx: BlockContext,
  dispatch?: (tr: Transaction) => void,
): boolean {
  const { block, blockPos } = ctx;
  const target = precedingLineBlock(state.doc, blockPos);
  const children = blockChildrenOf(block);

  if (target) {
    const targetLine = lineOf(target.node);
    if (!targetLine || !lineIsCaretTarget(target.node.type)) return true;
    const targetLineEnd = target.pos + 2 + targetLine.content.size;
    const tr = state.tr.replaceWith(blockPos, blockPos + block.nodeSize, children);
    tr.setSelection(TextSelection.create(tr.doc, targetLineEnd));
    return dispatchStructural(tr.scrollIntoView(), dispatch);
  }

  // Delete only if another block remains so the note keeps one block.
  const $block = state.doc.resolve(blockPos);
  if ($block.parent.childCount > 1 || children.length > 0) {
    const tr = state.tr.replaceWith(blockPos, blockPos + block.nodeSize, children);
    tr.setSelection(TextSelection.create(tr.doc, blockPos + 2));
    return dispatchStructural(tr.scrollIntoView(), dispatch);
  }
  return true;
}

function mergeIntoPrevious(
  state: Parameters<Command>[0],
  ctx: BlockContext,
  dispatch?: (tr: Transaction) => void,
): boolean {
  const { block, blockPos, line } = ctx;
  const target = precedingLineBlock(state.doc, blockPos);
  const targetLine = target ? lineOf(target.node) : null;
  if (!target || !targetLine || !lineIsCaretTarget(target.node.type)) return true;

  const targetLineEnd = target.pos + 2 + targetLine.content.size;
  // A code line forbids marks so they are dropped from the appended prose.
  const content =
    targetLine.type.name === 'codeLine' ? asCodeLineContent(line.content) : line.content;
  const children = blockChildrenOf(block);
  const isParent = target.pos < blockPos && blockPos < target.pos + target.node.nodeSize;
  const childrenAt = isParent ? blockPos : target.pos + target.node.nodeSize - 1;

  const tr = state.tr.delete(blockPos, blockPos + block.nodeSize);
  if (children.length > 0) tr.insert(childrenAt, children);
  tr.insert(targetLineEnd, content);
  tr.setSelection(TextSelection.create(tr.doc, targetLineEnd));
  return dispatchStructural(tr.scrollIntoView(), dispatch);
}

export const backspaceStructural: Command = (state, dispatch) => {
  const sel = state.selection;
  if (!(sel instanceof TextSelection) || !sel.empty) return false;
  const ctx = blockContext(state);
  if (!ctx || ctx.offset !== 0) return false;

  const { block, blockPos, line } = ctx;
  const schema = state.schema;

  if (containerBlockNames.has(block.type.name)) return true;

  if (block.type.name === 'tableCell') return true;

  const isText = block.type.name === 'paragraph';
  const empty = isContentVisuallyEmpty(line.content);

  if (block.type.name === 'image') {
    if (String(block.attrs.path ?? '') !== '' || !empty) return true;
    const $block = state.doc.resolve(blockPos);
    if ($block.nodeBefore !== null || $block.parent.childCount > 1) {
      return deleteEmptyBlock(state, ctx, dispatch);
    }
    const tr = convertBlockType(state.tr, blockPos, block, schema.nodes.paragraph, {
      content: 'clear',
    });
    tr.setSelection(TextSelection.create(tr.doc, blockPos + 2));
    return dispatchStructural(tr, dispatch);
  }

  if (isText) {
    const cell = cellStartContext(state);
    if (cell) return backspaceAtCellStart(state, ctx, cell, dispatch);
    if (empty) return deleteEmptyBlock(state, ctx, dispatch);
    return mergeIntoPrevious(state, ctx, dispatch);
  }

  const tr = convertBlockType(state.tr, blockPos, block, schema.nodes.paragraph, {
    content: 'preserve',
  });
  tr.setSelection(TextSelection.create(tr.doc, blockPos + 2));
  return dispatchStructural(tr, dispatch);
};

// ProseMirror's own join would re-parent that block instead.
export const deleteForwardStructural: Command = (state, dispatch) => {
  const sel = state.selection;
  if (!(sel instanceof TextSelection) || !sel.empty) return false;
  const ctx = blockContext(state);
  if (!ctx || ctx.offset !== ctx.line.content.size) return false;

  const { block, blockPos, line } = ctx;

  if (containerBlockNames.has(block.type.name)) return true;
  if (block.type.name === 'tableCell') return true;
  if (block.type.name === 'image') return true;

  const following = followingLineBlock(state.doc, ctx);
  if (!following || following.node.type.name !== 'paragraph') return true;
  const next = following.node;

  const nextLine = lineOf(next);
  if (!nextLine) return true;

  const lineContentEnd = blockPos + 2 + line.content.size;
  const content = line.type.name === 'codeLine' ? asCodeLineContent(nextLine.content) : nextLine.content;
  const children = blockChildrenOf(next);

  const tr = state.tr.delete(following.pos, following.pos + next.nodeSize);
  if (children.length > 0) tr.insert(following.pos, children);
  tr.insert(lineContentEnd, content);
  tr.setSelection(TextSelection.create(tr.doc, lineContentEnd));
  return dispatchStructural(tr.scrollIntoView(), dispatch);
};

function captionStart(pos: number): number {
  return pos + 2;
}

// An empty clipped caption has no DOM position so the target comes from the node.
export const arrowRightIntoCaption: Command = (state, dispatch) => {
  const sel = state.selection;
  if (!(sel instanceof TextSelection) || !sel.empty) return false;
  const ctx = blockContext(state);
  if (!ctx || ctx.offset !== ctx.line.content.size) return false;

  const afterPos = ctx.blockPos + ctx.block.nodeSize;
  const next = state.doc.resolve(afterPos).nodeAfter;
  if (!next || next.type.name !== 'image') return false;

  if (dispatch) {
    const tr = state.tr.setSelection(TextSelection.create(state.doc, captionStart(afterPos)));
    dispatch(tr.scrollIntoView());
  }
  return true;
};

export const arrowLeftIntoCaption: Command = (state, dispatch) => {
  const sel = state.selection;
  if (!(sel instanceof TextSelection) || !sel.empty) return false;
  const ctx = blockContext(state);
  if (!ctx || ctx.offset !== 0) return false;

  const prev = state.doc.resolve(ctx.blockPos).nodeBefore;
  if (!prev || prev.type.name !== 'image') return false;
  const prevLine = lineOf(prev);
  if (!prevLine) return false;

  const at = captionStart(ctx.blockPos - prev.nodeSize) + prevLine.content.size;
  if (dispatch) dispatch(state.tr.setSelection(TextSelection.create(state.doc, at)).scrollIntoView());
  return true;
};

export function structureKeyBindings(): Record<string, Command> {
  const escape = escapeLastBlock(splitBlock);
  return {
    Enter: splitBlock,
    'Shift-Enter': insertSoftBreak,
    'Mod-Enter': chainCommands(toggleChecklistItem, insertSoftBreak),
    Backspace: backspaceStructural,
    Delete: deleteForwardStructural,
    ArrowRight: chainCommands(arrowRightIntoCaption, escape),
    ArrowLeft: arrowLeftIntoCaption,
    ArrowDown: escape,
  };
}

// Mount it before baseKeymap.
export function structureKeymap(): Plugin {
  return keymap(structureKeyBindings());
}
