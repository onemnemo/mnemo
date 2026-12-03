import { Fragment, type Node as PMNode } from 'prosemirror-model';
import { TextSelection, type Command, type Transaction } from 'prosemirror-state';
import {
  blockChildrenOf,
  containerBlockNames,
  lineIsCaretTarget,
  lineOf,
  opaqueBlockNames,
} from '../blocks/shared';
import { asOwnUndoStep } from '../history';
import { asCodeLineContent, type BlockContext } from './structure';

export interface CellStart {
  readonly twoColumn: PMNode;
  readonly twoColumnPos: number;
  readonly leftCell: boolean;
  readonly cellBlockCount: number;
}

// Deeper blocks merge into an ordinary previous block and never touch the split.
export function cellStartContext(state: Parameters<Command>[0]): CellStart | null {
  const { $from } = state.selection;
  const blockDepth = $from.depth - 1;
  if (blockDepth < 1) return null;
  const cell = $from.node(blockDepth - 1);
  if (cell.type.name !== 'columnGroup') return null;
  // Index 0 in a cell is its mandatory line.
  if ($from.index(blockDepth - 1) !== 1) return null;
  const twoColumn = $from.node(blockDepth - 2);
  if (twoColumn.type.name !== 'twoColumn') return null;
  return {
    twoColumn,
    twoColumnPos: $from.before(blockDepth - 2),
    // Index 0 is the line and 1 and 2 are the left and right cells.
    leftCell: $from.index(blockDepth - 2) === 1,
    cellBlockCount: cell.childCount - 1,
  };
}

function previousContentBlock(doc: PMNode, before: number): { node: PMNode; pos: number } | null {
  let found: { node: PMNode; pos: number } | null = null;
  doc.nodesBetween(0, before, (node, pos) => {
    if (node.isTextblock) return false;
    // A table is one block so its cells are never merge targets.
    if (opaqueBlockNames.has(node.type.name)) {
      if (pos + node.nodeSize <= before) found = { node, pos };
      return false;
    }
    if (containerBlockNames.has(node.type.name)) return true;
    if (node.type.isBlock && lineOf(node)) {
      if (pos + node.nodeSize <= before) found = { node, pos };
        return false;
    }
    return true;
  });
  return found;
}

function withMergedContent(block: PMNode, content: Fragment): PMNode {
  const line = lineOf(block)!;
  const tail = line.type.name === 'codeLine' ? asCodeLineContent(content) : content;
  const newLine = line.type.create(line.attrs, line.content.append(tail));
  return block.type.create(block.attrs, [newLine, ...blockChildrenOf(block)]);
}

function rebuildCell(cell: PMNode, blocks: readonly PMNode[]): PMNode {
  return cell.type.create(cell.attrs, [lineOf(cell)!, ...blocks]);
}

function rebuildTwoColumn(tc: PMNode, leftCell: PMNode, rightCell: PMNode): PMNode {
  return tc.type.create(tc.attrs, [lineOf(tc)!, leftCell, rightCell]);
}

export function backspaceAtCellStart(
  state: Parameters<Command>[0],
  ctx: BlockContext,
  cell: CellStart,
  dispatch?: (tr: Transaction) => void,
): boolean {
  const { blockPos, line } = ctx;
  const prev = previousContentBlock(state.doc, blockPos);
  if (!prev || !lineOf(prev.node) || !lineIsCaretTarget(prev.node.type)) return true;

  const tc = cell.twoColumn;
  const tcPos = cell.twoColumnPos;
  const tcEnd = tcPos + tc.nodeSize;
  const leftGroup = tc.child(1);
  const rightGroup = tc.child(2);
  const leftBlocks = blockChildrenOf(leftGroup);
  const rightBlocks = blockChildrenOf(rightGroup);
  const dissolving = cell.cellBlockCount === 1;

  const prev2 = withMergedContent(prev.node, line.content);
  const seamOffset = lineOf(prev.node)!.content.size;

  const tr = state.tr;
  let scanFrom: number;

  if (cell.leftCell) {
    // Prev sits above the split so the two spans are edited separately.
    tr.replaceWith(prev.pos, prev.pos + prev.node.nodeSize, prev2);
    const at = tr.mapping.map(tcPos);
    const to = tr.mapping.map(tcEnd);
    const tcReplacement = dissolving
      ? Fragment.fromArray(rightBlocks)
      : Fragment.from(rebuildTwoColumn(tc, rebuildCell(leftGroup, leftBlocks.slice(1)), rightGroup));
    tr.replaceWith(at, to, tcReplacement);
    scanFrom = prev.pos;
  } else {
    // Prev is the last left block so one replacement covers both.
    const promotedLeft = [...leftBlocks.slice(0, -1), prev2];
    const replacement = dissolving
      ? Fragment.fromArray(promotedLeft)
      : Fragment.from(
          rebuildTwoColumn(
            tc,
            rebuildCell(leftGroup, promotedLeft),
            rebuildCell(rightGroup, rightBlocks.slice(1)),
          ),
        );
    tr.replaceWith(tcPos, tcEnd, replacement);
    scanFrom = tcPos;
  }

  // prev2 is inserted by reference so the caret finds it after a dissolve.
  let caret: number | null = null;
  tr.doc.nodesBetween(scanFrom, tr.doc.content.size, (node, pos) => {
    if (caret !== null) return false;
    if (node === prev2) {
      caret = pos + 2 + seamOffset;
      return false;
    }
    return true;
  });
  if (caret !== null) tr.setSelection(TextSelection.create(tr.doc, caret));
  if (dispatch) dispatch(asOwnUndoStep(tr.scrollIntoView()));
  return true;
}
