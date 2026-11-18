/**
 * Paste, across every source a clipboard can carry.
 *
 * The ladder, in order of fidelity:
 *
 *  1. Our own copy, still in the session buffer: the exact slice, restored
 *     losslessly and placed by the mode it was copied in (whole blocks split in
 *     as siblings, a text range merges inline).
 *  2. Our own copy whose buffer is gone (a copy from a previous run): the exact
 *     slice rebuilt from the JSON payload, then placed the same way.
 *  3. HTML from another app: sanitised, parsed with our schema, and dropped in
 *     with ProseMirror's own fitting, the way any browser paste behaves. An
 *     over-large paste degrades to plain text rather than being parsed. A markdown
 *     editor's HTML is skipped here when it carries no structure of its own and
 *     the plain text beside it reads as markdown, so pasted markdown becomes
 *     blocks rather than literal syntax.
 *  4. Plain text: read as Mnemo markdown, the desktop's only paste dialect, so a
 *     pasted markdown document becomes real blocks. One line folds inline at the
 *     caret; a run of blocks is placed like an Enter split. Only genuinely empty
 *     text is left to the editor's default.
 *
 * Every pasted block has its identity cleared so the pipeline mints fresh sids,
 * unsafe link marks are stripped, and every insertion is one undo step.
 *
 * A paste that carries image blocks restages their bytes first: each referenced
 * asset is re-uploaded to a fresh managed id and the block's path is rewritten
 * before the single insert, so the paste owns its own copies rather than pointing
 * at the source's. That turns the insertion asynchronous, behind a cancellable
 * progress overlay; a paste with no restageable image stays fully synchronous.
 *
 * The whole thing is hardened against a hostile clipboard: the private payload
 * and every MIME are attacker-reachable, so each insertion is wrapped and can
 * only fail closed. This is not defensive habit, it is load-bearing: ProseMirror
 * calls `preventDefault` only after `handlePaste` returns, so a throw here would
 * let the browser fall back to natively pasting the unsanitised HTML, firing
 * remote loads and skipping the sanitiser entirely. So a malformed or over-deep
 * payload degrades to the sanitised HTML or plain-text path; it never throws.
 */

import { Fragment, Slice, type Node as PMNode, type Schema } from 'prosemirror-model';
import { TextSelection, type EditorState, type Transaction } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';

import type { BlockRegistry } from '../editor/registry/build';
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
  remapImagePaths,
  stageImageAssets,
  type PasteAssetSupport,
} from './stage-assets';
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

/** A ceiling on the plain-text degrade path, so an over-large paste stays bounded there too. */
const MAX_PLAIN_TEXT_LENGTH = 2_000_000;

/**
 * Whether the clipboard's plain text is the truer reading of what was copied.
 *
 * A markdown editor puts the literal markdown on text/plain and a trivially
 * wrapped copy of that same text on text/html (`<p># Heading</p>`), so the HTML
 * path would paste the syntax verbatim. The comparison is what makes that safe:
 * the plain text wins only when the HTML has no structure of its own to lose,
 * because rendered page text routinely holds a line that reads as markdown (a
 * numbered step, a quoted mail line, a rule of dashes) and a semantic fragment
 * must not lose its headings and links to that coincidence.
 */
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

/**
 * Whether a parsed HTML fragment carries anything a markdown reading of the
 * plain text beside it would destroy: a block type other than a bare paragraph,
 * or any mark. A fragment of plain paragraphs carries nothing, which is exactly
 * the shape a markdown editor's wrapped syntax arrives in.
 */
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
    // Our clip, but placement failed or there was nothing to place: fall through
    // to the HTML / plain-text path rather than crash or reparse.
  }

  // A cell grid (our own cell copy, Excel or Google Sheets) fills cells when the
  // caret is in a table and becomes a fresh table when a real HTML table is pasted
  // outside one. Only a grid of more than one cell, and never inside a source line
  // where a tab is content, so an ordinary paste still folds in as text below.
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
      // A markdown editor emits the literal markdown on text/plain and a
      // trivially wrapped copy of it on text/html; when the markdown reading is
      // the richer one, the plain-text path below turns it into blocks instead.
      if (parsed !== 'too-large' && parsed !== null && !markdownReadsRicher(data, parsed.slice)) {
        placed = placeExternal(view, parsed.slice, registry);
      }
    } catch {
      // Even the parser is fed attacker input; a throw here must not escape, or
      // the browser would native-paste the raw HTML.
      placed = false;
    }
    if (placed) return true;
    return pastePlainText(view, data, registry, support, progress);
  }

  // No HTML at all: plain text, read as the desktop's markdown paste dialect.
  // Empty or whitespace-only text is nothing block-structured to handle, so it
  // is left to the editor's own default rather than claimed and dropped.
  if (data.getData('text/plain').trim() === '') return false;
  return pastePlainText(view, data, registry, support, progress);
}

/** A pasted URL over selected prose changes its destination without replacing its words. */
function pasteLinkOverSelection(view: EditorView, data: DataTransfer): boolean {
  const selection = view.state.selection;
  if (!(selection instanceof TextSelection) || selection.empty || inSourceLine(view.state)) return false;
  if (data.getData('text/html').trim() !== '') return false;
  const href = linkTargetFromText(data.getData('text/plain'));
  return href ? applyLink(href)(view.state, view.dispatch) : false;
}

/** Reconstruct an attacker-reachable JSON payload, never letting a bad one throw out. */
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

/** Place an internal slice: fresh identity, unsafe links dropped, split-in or inline-merge. */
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
    // A structurally invalid payload can throw only when placed, not when
    // deserialized; fail closed so the caller degrades instead of the tab.
    return false;
  }
}

function placeExternal(view: EditorView, slice: Slice, registry: BlockRegistry): boolean {
  try {
    return dispatchPaste(view, placePaste(view.state, slice, externalShape(slice), registry));
  } catch {
    return false;
  }
}

/**
 * How a foreign fragment lands, by the same rule the markdown reading of the
 * same text follows: one plain paragraph folds into the line at the caret, the
 * everyday "paste a sentence" case, and anything more takes its place as
 * blocks. Left to the generic replace, a run's first block would fold into the
 * caret's line and the rest would nest under that block as its children.
 */
function externalShape(slice: Slice): PasteShape {
  const only = slice.content.childCount === 1 ? slice.content.firstChild : null;
  return only?.type.name === 'paragraph' && only.childCount === 1 ? 'merge' : 'blocks';
}

/**
 * Read the clipboard's plain text as Mnemo markdown, capped, and always claim it.
 *
 * A single line of ordinary text folds inline at the caret, the everyday "paste
 * a word" case; a run of blocks is placed like an Enter split; and a paste
 * inside a code or sketch line stays literal, since markdown structure is
 * content there, not syntax. Every branch is wrapped: a throw here would let the
 * browser native-paste whatever raw HTML we just declined, so a bad parse or an
 * unplaceable slice degrades to a literal insert instead.
 */
function pastePlainText(
  view: EditorView,
  data: DataTransfer,
  registry: BlockRegistry,
  support: PasteAssetSupport | undefined,
  progress: PasteProgressReporter,
): boolean {
  // Normalized first, or a lone '\r' would be stripped and join two lines.
  const raw = normalizeLineBreaks(data.getData('text/plain').slice(0, MAX_PLAIN_TEXT_LENGTH));
  const text = stripControlChars(raw);
  if (text === '') return true;

  try {
    // Source content is literal: re-parsing a fence pasted into code would eat it.
    if (inSourceLine(view.state)) {
      dispatchPaste(view, view.state.tr.insertText(text));
      return true;
    }

    const blocks = parseMarkdownToBlocks(text);
    if (blocks.length === 0) return true;

    const mapper = createDocumentMapper(view.state.schema, registry);

    // One line of ordinary text merges into the current line rather than
    // splitting a new block off, the way the desktop merges a single Text block.
    // Inline content cannot carry an image block, so this path never stages.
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
    // A hostile or malformed paste threw while parsing or placing: fall back to a
    // literal insert so the event is still handled and never native-pasted.
    try {
      dispatchPaste(view, view.state.tr.insertText(text));
    } catch {
      // Nothing safe to insert; still claim the event below.
    }
    return true;
  }
}

/** Builds the insertion transaction for a placed content run against a given state. */
type Placement = (state: EditorState, content: Slice) => Transaction;

/**
 * Place a prepared content run, restaging its images first if it has any.
 *
 * With nothing to stage this is the old synchronous path: place against the
 * current state and dispatch. With images it claims the paste now, returning true,
 * and finishes asynchronously once the bytes are re-uploaded, so the insert never
 * references an asset the source could delete. The placement runs against the
 * *fresh* state after staging, since the document may have moved on meanwhile.
 */
function commitPaste(
  view: EditorView,
  content: Slice,
  place: Placement,
  support: PasteAssetSupport | undefined,
  progress: PasteProgressReporter,
): boolean {
  const paths = collectStageablePaths(content.content, support);
  if (paths.length === 0) {
    return dispatchPaste(view, place(view.state, content));
  }
  // support is defined whenever paths is non-empty (collect returns [] without it).
  void runStagedPaste(view, content, place, paths, support as PasteAssetSupport, progress);
  return true;
}

/**
 * Restage a paste's images, then insert once. All-or-nothing before the single
 * transaction: the uploads finish first, so the one insert is atomic and one undo
 * step. A cancel or a torn-down view inserts nothing; a per-image upload failure
 * keeps that image's original reference. Every failure is contained here, because
 * the caller already returned true and cannot report one.
 */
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
    dispatchPaste(view, place(view.state, remapped));
  } catch {
    // Cancelled, or placement threw after staging: the event was already claimed,
    // so nothing is inserted rather than a half-staged run. The uploads that did
    // land reference no saved note and the host's asset sweep collects them.
  } finally {
    progress.end();
  }
}

/**
 * A cell grid dropped into the note.
 *
 * Inside a table it spreads across cells from the caret, growing the table to fit
 * and landing the caret in the last cell it filled. Outside one, a grid that came
 * from a real HTML table becomes a fresh table placed like any pasted block; a tab
 * separated paste outside a table returns false so the text path keeps it as
 * ordinary text, tabs and all, rather than a table nobody asked for.
 */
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

/**
 * The cells of the clipboard's HTML table as lines that keep their marks, or the
 * plain grid when the HTML does not read back as a table of the same shape.
 */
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

/** The table cell the caret sits in, with the enclosing table's position, or null. */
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

function dispatchPaste(view: EditorView, tr: Transaction): boolean {
  if (!tr.docChanged) return false;
  view.dispatch(asOwnUndoStep(tr).scrollIntoView());
  return true;
}
