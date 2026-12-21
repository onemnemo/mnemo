// A throw would let the browser paste raw HTML so a bad clipboard degrades and never throws.

import { Fragment, Slice, type Node as PMNode, type Schema } from 'prosemirror-model';
import { TextSelection, type EditorState, type Transaction } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';

import type { BlockRegistry } from '../editor/registry/build';
import { dispatchPastedBlocks } from '../editor/commands/database-change';
import { asOwnUndoStep } from '../editor/history';
import { createDocumentMapper } from '../editor/mapper/document';
import { lineOf } from '../editor/blocks/shared';
import type { ClipboardMode } from './internal-buffer';
import { readStashedSlice } from './internal-buffer';
import { withFreshIdentity } from './clear-identity';
import { dropUnsafeLinks } from './scrub-marks';
import { parseMarkdownToBlocks } from './markdown-blocks';
import { parseExternalHtml } from './parse-html';
import { inSourceLine, placePaste, type PasteShape } from './place-paste';
import {
  collectStageablePaths,
  remapAttr,
  remapImagePaths,
  stageImageAssets,
  type PasteAssetSupport,
} from './stage-assets';
import { pasteLanding } from './paste-landing';
import { storePasteProgress, type PasteProgressReporter } from './paste-progress';
import { readClipMeta } from './read-clipboard';
import { isMultiCell, parseClipboardGrid } from './table-grid';
import { normalizeLineBreaks, stripControlChars } from '../editor/pipeline/control-chars';
import {
  cellAtPos,
  cellCaretPos,
  gridToTable,
  rowCells,
  tableRows,
  writeCells,
  type GridValue,
} from '../editor/table/model';
import { applyLink } from '../editor/marks/link-commands';
import { linkTargetFromText } from '../model/autolink';

const MAX_PLAIN_TEXT_LENGTH = 2_000_000;

// The plain text is used only when the HTML has no structure to lose.
function markdownReadsRicher(data: DataTransfer, html: Slice): boolean {
  if (htmlCarriesStructure(html)) return false;
  const text = data.getData('text/plain');
  if (text.trim() === '') return false;
  try {
    return parseMarkdownToBlocks(text.slice(0, MAX_PLAIN_TEXT_LENGTH)).some((b) => b.type !== 'Text');
  } catch {
    return false;
  }
}

function htmlCarriesStructure(slice: Slice): boolean {
  let rich = false;
  slice.content.descendants((node) => {
    if (rich) return false;
    if (node.marks.length > 0) rich = true;
    else if (node.isBlock && node.type.name !== 'paragraph' && node.type.name !== 'line') rich = true;
    return !rich;
  });
  return rich;
}

export function handleInternalPaste(
  view: EditorView,
  data: DataTransfer | null,
  registry: BlockRegistry,
  support?: PasteAssetSupport,
  progress: PasteProgressReporter = storePasteProgress,
): boolean {
  if (!data) return false;
  const { schema } = view.state;

  const meta = readClipMeta(data);
  if (meta) {
    const buffered = readStashedSlice(meta.nonce);
    if (buffered && placeInternal(view, registry, buffered.slice, buffered.mode, support, progress)) {
      return true;
    }
    if (!buffered && meta.payload && placeFromJson(view, registry, meta.payload.slice, meta.mode, support, progress)) {
      return true;
    }
  }

  if (!inSourceLine(view.state)) {
    const parsed = parseClipboardGrid(data);
    if (parsed && isMultiCell(parsed.grid) && pasteGrid(view, parsed, data, registry)) {
      return true;
    }
  }

  if (pasteLinkOverSelection(view, data)) return true;

  const html = data.getData('text/html');
  if (html.trim() !== '') {
    let placed = false;
    try {
      const parsed = parseExternalHtml(html, schema);
      if (parsed !== 'too-large' && parsed !== null && !markdownReadsRicher(data, parsed.slice)) {
        placed = placeExternal(view, parsed.slice, registry);
      }
    } catch {
      // The parser gets attacker input. A throw here must not escape.
      placed = false;
    }
    if (placed) return true;
    return pastePlainText(view, data, registry, support, progress);
  }

  if (data.getData('text/plain').trim() === '') return false;
  return pastePlainText(view, data, registry, support, progress);
}

function pasteLinkOverSelection(view: EditorView, data: DataTransfer): boolean {
  const selection = view.state.selection;
  if (!(selection instanceof TextSelection) || selection.empty || inSourceLine(view.state)) return false;
  if (data.getData('text/html').trim() !== '') return false;
  const href = linkTargetFromText(data.getData('text/plain'));
  return href ? applyLink(href)(view.state, view.dispatch) : false;
}

function placeFromJson(
  view: EditorView,
  registry: BlockRegistry,
  sliceJson: unknown,
  mode: ClipboardMode,
  support: PasteAssetSupport | undefined,
  progress: PasteProgressReporter,
): boolean {
  let slice: Slice;
  try {
    slice = Slice.fromJSON(view.state.schema, sliceJson);
  } catch {
    return false;
  }
  return placeInternal(view, registry, slice, mode, support, progress);
}

function placeInternal(
  view: EditorView,
  registry: BlockRegistry,
  slice: Slice,
  mode: ClipboardMode,
  support: PasteAssetSupport | undefined,
  progress: PasteProgressReporter,
): boolean {
  try {
    const prepared = dropUnsafeLinks(withFreshIdentity(slice, registry));
    const place: Placement = (state, content) =>
      placePaste(state, content, mode === 'blocks' ? 'blocks' : 'merge', registry);
    return commitPaste(view, prepared, place, support, progress);
  } catch {
    // An invalid payload can throw only when placed. The paste therefore fails closed.
    return false;
  }
}

function placeExternal(view: EditorView, slice: Slice, registry: BlockRegistry): boolean {
  try {
    const shape = externalShape(slice);
    return landPaste(view, slice, (state, content) => placePaste(state, content, shape, registry));
  } catch {
    return false;
  }
}

function externalShape(slice: Slice): PasteShape {
  const only = slice.content.childCount === 1 ? slice.content.firstChild : null;
  return only?.type.name === 'paragraph' && only.childCount === 1 ? 'merge' : 'blocks';
}

// The event is always claimed.
function pastePlainText(
  view: EditorView,
  data: DataTransfer,
  registry: BlockRegistry,
  support: PasteAssetSupport | undefined,
  progress: PasteProgressReporter,
): boolean {
  // Normalize first. Otherwise a lone '\r' would be stripped and join two lines.
  const raw = normalizeLineBreaks(data.getData('text/plain').slice(0, MAX_PLAIN_TEXT_LENGTH));
  const text = stripControlChars(raw);
  if (text === '') return true;

  try {
    // Source content is literal. Re-parsing a fence pasted into code would eat it.
    if (inSourceLine(view.state)) {
      dispatchPaste(view, view.state.tr.insertText(text));
      return true;
    }

    const blocks = parseMarkdownToBlocks(text);
    if (blocks.length === 0) return true;

    const mapper = createDocumentMapper(view.state.schema, registry);

    if (blocks.length === 1 && blocks[0].type === 'Text') {
      const line = lineOf(mapper.toNode(blocks[0]));
      const inline = dropUnsafeLinks(new Slice(line ? line.content : Fragment.empty, 0, 0));
      dispatchPaste(view, placePaste(view.state, inline, 'merge', registry));
      return true;
    }

    const nodes = blocks.map((block) => mapper.toNode(block));
    const run = dropUnsafeLinks(new Slice(Fragment.fromArray(nodes), 0, 0));
    const place: Placement = (state, content) => placePaste(state, content, 'blocks', registry);
    return commitPaste(view, run, place, support, progress);
  } catch {
    // A bad paste threw while parsing or placing. Fall back to a literal insert and claim the event.
    try {
      dispatchPaste(view, view.state.tr.insertText(text));
    } catch {
    }
    return true;
  }
}

type Placement = (state: EditorState, content: Slice) => Transaction;

// Images restage asynchronously so placement uses the state at that point.
function commitPaste(
  view: EditorView,
  content: Slice,
  place: Placement,
  support: PasteAssetSupport | undefined,
  progress: PasteProgressReporter,
): boolean {
  const paths = collectStageablePaths(content.content, support);
  if (paths.length === 0) return landPaste(view, content, place);
  // support is defined whenever paths is non-empty (collect returns [] without it).
  void runStagedPaste(view, content, place, paths, support as PasteAssetSupport, progress);
  return true;
}

async function runStagedPaste(
  view: EditorView,
  content: Slice,
  place: Placement,
  paths: readonly string[],
  support: PasteAssetSupport,
  progress: PasteProgressReporter,
): Promise<void> {
  const controller = new AbortController();
  progress.begin(paths.length, () => controller.abort());
  try {
    const staged = await stageImageAssets(paths, support, controller.signal, (done) =>
      progress.advance(done),
    );
    if (controller.signal.aborted || view.isDestroyed) return;
    const remapped = new Slice(remapImagePaths(content.content, staged), content.openStart, content.openEnd);
    landPaste(view, remapped, place);
  } catch {
  } finally {
    progress.end();
  }
}

function pasteGrid(
  view: EditorView,
  parsed: { grid: string[][]; fromHtml: boolean },
  data: DataTransfer,
  registry: BlockRegistry,
): boolean {
  const { grid, fromHtml } = parsed;
  const at = tableCellUnderCaret(view.state);
  if (at) {
    const cells = fromHtml ? richGrid(view.state.schema, data.getData('text/html'), grid) : grid;
    const next = writeCells(at.node, { row: at.row, col: at.col }, cells);
    const tr = view.state.tr.replaceWith(at.tablePos, at.tablePos + at.node.nodeSize, next);
    const width = grid.reduce((widest, row) => Math.max(widest, row.length), 0);
    const caret = cellCaretPos(next, at.tablePos, at.row + grid.length - 1, at.col + width - 1, 'end');
    if (caret !== null) tr.setSelection(TextSelection.create(tr.doc, caret));
    return dispatchPaste(view, tr);
  }
  if (!fromHtml) return false;
  const table = gridToTable(view.state.schema, grid);
  const run = new Slice(Fragment.from(table), 0, 0);
  return dispatchPaste(view, placePaste(view.state, run, 'blocks', registry));
}

export function richGrid(schema: Schema, html: string, plain: string[][]): GridValue[][] {
  try {
    const outcome = parseExternalHtml(html, schema);
    const only = outcome !== null && outcome !== 'too-large' && outcome.slice.content.childCount === 1
      ? outcome.slice.content.firstChild
      : null;
    if (!only || only.type.name !== 'table') return plain;
    const rows = tableRows(only).map((row) =>
      rowCells(row).map((cell) => {
        const first = cell.firstChild;
        return first && first.type.name === 'line' ? first : schema.nodes.line.create();
      }),
    );
    const sameShape = rows.length === plain.length && rows.every((row, index) => row.length === plain[index].length);
    return sameShape ? rows : plain;
  } catch {
    return plain;
  }
}

function tableCellUnderCaret(
  state: EditorState,
): { tablePos: number; node: PMNode; row: number; col: number } | null {
  const { $from } = state.selection;
  for (let depth = $from.depth; depth > 0; depth--) {
    const node = $from.node(depth);
    if (node.type.name !== 'table') continue;
    const tablePos = $from.before(depth);
    const cell = cellAtPos(node, tablePos, state.selection.from);
    return cell ? { tablePos, node, row: cell.row, col: cell.col } : null;
  }
  return null;
}

/** Places content that can hold database blocks. A database still shown elsewhere is pasted as a copy. */
function landPaste(view: EditorView, content: Slice, place: Placement): boolean {
  const landing = pasteLanding(view);
  return dispatchPastedBlocks(view, {
    build: (state, copies) => {
      const blocks = remapAttr(content.content, 'database', 'databaseId', copies);
      return landing.build(state, (at) => place(at, new Slice(blocks, content.openStart, content.openEnd)));
    },
    send: landing.send,
    hold: landing.hold,
  });
}

function dispatchPaste(view: EditorView, tr: Transaction): boolean {
  if (!tr.docChanged) return false;
  view.dispatch(asOwnUndoStep(tr).scrollIntoView());
  return true;
}
