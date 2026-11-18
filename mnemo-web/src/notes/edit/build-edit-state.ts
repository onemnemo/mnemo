/**
 * Turns a note's stored blocks into an *editable* `EditorState`, or a quarantine
 * reason, the sibling of `read/build-state.ts`, differing only in the plugin
 * stack it wires.
 *
 * The load-and-quarantine decision is identical to the read path and stays that
 * way on purpose: whether a note can become a document is a property of its
 * bytes, not of whether the caret is allowed in. So the same mapper runs, the
 * same quarantine reason comes back, and only when the blocks are representable
 * does this add the editing behaviour on top.
 *
 * What the read state omits and this adds is every plugin that reacts to a change
 * the user makes: the structural key commands, the formatting keymap, the
 * markdown input shortcuts, the invariant pipeline that repairs the document
 * after each edit, the undo history and its grouping, plus the two decorations
 * shared with the read path: the ordered-list numbers and the reserved block
 * heights that let the engine skip what is off screen. The order is load-bearing
 * where two plugins bind one key or append after another, and is documented on
 * `editorPlugins`.
 */

import { EditorState, type Plugin } from 'prosemirror-state';
import { keymap } from 'prosemirror-keymap';
import { baseKeymap } from 'prosemirror-commands';
import { editorSchema } from '../editor/schema';
import {
  createDocumentMapper,
  type DocumentMapper,
  type QuarantineReason,
} from '../editor/mapper/document';
import { blockIdentityPlugin } from '../editor/pipeline/block-identity';
import { invariantPipeline } from '../editor/pipeline/invariants';
import { inputTriggerPlugin } from '../editor/pipeline/input-triggers';
import { columnSplitterPlugin } from '../editor/pipeline/column-splitter';
import { containerCaretGuard } from '../editor/pipeline/container-caret';
import { imageClipboardPlugin } from '../editor/pipeline/image-clipboard';
import { clipboardPlugin } from '../clipboard/clipboard-plugin';
import { defaultPasteAssetSupport } from '../clipboard/stage-assets';
import { nestedInputGuard } from '../editor/pipeline/nested-input';
import { trailingClickPlugin } from '../editor/pipeline/trailing-click';
import { selectionDragPlugin } from '../editor/pipeline/selection-drag';
import { numberedListPlugin } from '../editor/pipeline/list-numbers';
import { listStartPlugin } from '../editor/pipeline/list-starts';
import { tableHeaderPlugin } from '../editor/table/header-decorations';
import { imageCaptionCaretPlugin } from '../editor/blocks/image-caption-caret';
import { codeHighlightPlugin } from '../editor/code/highlight';
import { codeKeymap } from '../editor/code/code-keymap';
import { crossBlockRangePlugin } from '../editor/commands/range-delete';
import { columnLanesPlugin } from '../editor/pipeline/column-lanes';
import { slashHintPlugin } from '../editor/pipeline/slash-hint';
import { controlCharGuard, controlCharTextInputGuard } from '../editor/pipeline/control-chars';
import { findPlugin } from '../find/find-plugin';
import { proofingPlugin } from '../proofing/proofing-plugin';
import { blockSelectionPlugin } from '../selection/block-selection-plugin';
import { gapCursorPlugin } from '../selection/gap-cursor-plugin';
import { resolveServices } from '../editor/view/nodeviews';
import type { EditorServices } from '../editor/registry/types';
import { listNestingKeymap } from '../editor/commands/list-nesting';
import { collapseSelectionKeymap } from '../editor/commands/collapse-selection';
import { blockKeysPlugin } from '../editor/commands/block-keys';
import { dragMarksPlugin } from '../editor/chrome/drag-marks';
import { structureKeymap } from '../editor/commands/structure';
import { editorKeymap } from '../editor/commands';
import { editorHistory, historyBoundaryPlugin } from '../editor/history';
import { formattingToolbarPlugin } from '../editor/toolbar/formatting-toolbar';
import { equationOpenOnInsert } from '../editor/atoms';
import { slashMenuPlugin } from '../editor/slash';
import { symbolPalettePlugin, symbolPickerPlugin } from '../editor/symbols';
import { linkInteractionPlugin } from '../editor/marks/link-interaction';
import { autoLinkPlugin } from '../editor/marks/auto-link';
import { scriptAssistancePlugin, scriptEscapeKeymap } from '../editor/scripts/assistance';
import { scriptShortcutTriggers } from '../editor/scripts/shortcuts';
import type { BlockRegistry } from '../editor/registry/build';
import type { InlineMapper } from '../editor/mapper/inline';
import type { Block } from '../model/types';

export type NoteEditState =
  | {
      readonly ok: true;
      readonly state: EditorState;
      readonly registry: BlockRegistry;
      /**
       * The same mapper the state was built with, for the way back out.
       *
       * Saving has to serialize through it, and a second mapper built from a
       * second `editorSchema()` would compare node types by identity against a
       * schema this document was never made from.
       */
      readonly mapper: DocumentMapper;
    }
  | { readonly ok: false; readonly reason: QuarantineReason };

/**
 * The editable plugin stack, in precedence order.
 *
 * ProseMirror gives an earlier plugin first refusal on a key, so the ordering is
 * a real decision, not a list:
 *
 *  - `nestedInputGuard` is first because its whole job is to answer before the
 *    others: an event from a text input inside the editor belongs to that input,
 *    and every plugin below would otherwise treat it as a document edit.
 *  - `trailingClickPlugin` claims a press in the space under the last block and
 *    nothing else. It is high up so no plugin below reads that press as one on
 *    the block it happened to land nearest, which for a table is a cell.
 *  - `slashMenuPlugin` takes the arrow keys and Enter, whatever modifier rides
 *    along, while its menu is open, so it has to precede every keymap. It
 *    declines every key when the menu is closed, which is almost always.
 *  - `symbolPalettePlugin` is the same shape for the backslash palette and
 *    sits directly after it for the same reason. The two can never be open
 *    at once: each is raised by its own trigger character at the caret.
 *  - `blockSelectionPlugin` claims Backspace/Delete and Escape only while a
 *    block selection is live, and Ctrl+A always; it must precede the structural
 *    keymap so those win over the per-character handlers, and it declines
 *    everything else, so it is invisible until a selection exists. Ctrl+A is
 *    claimed unconditionally because both of its stages are its own, the block's
 *    content first and every block second, and `baseKeymap`'s select-all (which
 *    takes the whole document in one press) must never be reached.
 *  - `gapCursorPlugin` follows the block selection and precedes everything that
 *    could claim the same key first. It takes an arrow only at the edge of a
 *    block with a caret-less neighbour, Enter and typing only while a gap cursor
 *    is live, and Backspace or Delete only when they point at a neighbour with
 *    no line to merge into, which is exactly what the structural keymap below
 *    swallows.
 *    Its place after the block selection is what makes the second press a
 *    delete: the first marks the block, and from then on that plugin owns both
 *    keys.
 *  - `inputTriggerPlugin` runs on text input, not on a key chord, so it sits
 *    before the keymaps without competing with them.
 *  - `scriptAssistancePlugin` follows the conversion triggers so a terminating
 *    Space converts literal syntax first. When no syntax is pending, it ends an
 *    inherited script without disturbing bold or another ordinary mark.
 *  - `autoLinkPlugin` follows the markdown triggers. Both read text input, and
 *    a block marker such as `# ` must convert the block before a generic text
 *    completion rule can see the same space.
 *  - `crossBlockRangePlugin` owns Backspace, Delete and typing over a text
 *    range that runs from one block into another, for the same reason the
 *    structural keymap owns the caret cases: the generic replace below it reads
 *    the schema alone, and `line block*` lets it re-parent a cut container's
 *    rows or cells into the block the range started in. It declines every other
 *    selection, including a range inside one block.
 *  - `controlCharTextInputGuard` is last among the `handleTextInput` plugins,
 *    so every trigger gets first refusal on the character.
 *  - `structureKeymap` must precede `baseKeymap`: both bind Enter, Backspace
 *    and Delete, and ours has to win so a split or a join lands our block
 *    shapes instead of `baseKeymap`'s generic `joinForward`, which does not
 *    know this schema's line/block split and re-parents instead of merging.
 *    It declines (returns false) for the cases it does not own, a mid-line
 *    Backspace or Delete among them, and those fall through to the base
 *    behaviour.
 *  - `editorKeymap` carries the formatting chords, which collide with nothing
 *    structural; its place before `baseKeymap` is for tidiness, not correctness.
 *  - `baseKeymap` is the ProseMirror default of last resort.
 *  - `invariantPipeline` reacts after the fact through `appendTransaction`, and
 *    `numberedListPlugin` and `findPlugin` only decorate;
 *    none of them touch key dispatch except `findPlugin`, which claims Ctrl+F
 *    (unclaimed by anything above) and Escape only while find is open.
 *  - `controlCharGuard` follows it, another `appendTransaction` repair on the
 *    same `changedRanges`, and the backstop for drops, IME and autocorrect.
 *  - `blockKeysPlugin` sits under the text-range collapse, so Escape marks the caret's
 *    block only once menus, a block selection, find, script mode and a text range have
 *    each declined it. Its other chords have no earlier owner.
 *  - `scriptEscapeKeymap` follows find, so the first Escape closes that surface
 *    and a later Escape can end an explicitly armed subscript or superscript.
 *  - `blockIdentityPlugin` also only appends. Its place after the pipeline is
 *    not load-bearing, a block the pipeline itself creates gets its identity on
 *    the next append round either way, but reading it last matches when it
 *    acts, which is once everything else has settled on a shape.
 *  - `historyBoundaryPlugin` comes last among the plugins this ordering
 *    actually governs, and that placement *is* load-bearing. It closes the
 *    undo group after a discrete edit, and everything a repair plugin
 *    appends has to be inside that edit rather than after it. Closing first
 *    would leave the repair to open a group of its own, so undoing a split
 *    would take two presses, one for the repair, one for the split.
 *  - `formattingToolbarPlugin` binds one key, the chord that moves focus into
 *    the toolbar, and nothing else here or in `baseKeymap` claims it. It has no
 *    `appendTransaction` either, so it takes no part in the precedence this
 *    ordering describes and is listed near the end.
 *  - `linkInteractionPlugin` is last, and has to be after the toolbar: the
 *    toolbar's plugin view is what publishes the link flyout that this one's
 *    Edit action opens, and plugin views are built in this order.
 */
export function editorPlugins(
  registry: BlockRegistry,
  inline: InlineMapper,
  services?: Partial<EditorServices>,
): Plugin[] {
  return [
    nestedInputGuard(),
    // Claims one press and only one: the left button, in the space under the last
    // block. Ahead of everything else so no other plugin reads it as a press on
    // the block it landed nearest.
    trailingClickPlugin(),
    // Before ProseMirror's own drag handler so a marked text range cannot become
    // a native move or copy operation. It declines empty and node selections.
    selectionDragPlugin(),
    // Before anything that could read a paste as text input; it claims only pastes and
    // drops carrying image files and declines everything else.
    imageClipboardPlugin(resolveServices(services)),
    // Directly after the image plugin so an image-file paste is still claimed
    // first: it owns copy, cut and paste, reads the document rather than the DOM,
    // and dispatches no step on copy, so it never dirties the note. It restages
    // pasted images through the same services the node views resolve assets with.
    clipboardPlugin(registry, inline, defaultPasteAssetSupport(resolveServices(services))),
    // Given the same services the node views get: the page row creates the note
    // its card will point at before it writes anything into the document.
    slashMenuPlugin(registry, { services: resolveServices(services) }),
    symbolPalettePlugin(),
    symbolPickerPlugin(),
    // Before the structural keymap so that, while a block selection is live, it
    // claims Backspace/Delete (delete the selection) and Escape (clear it)
    // before the per-character handlers see them, and so that it owns both
    // stages of Ctrl+A. It declines every key when nothing is selected and the
    // chord is not select-all, so the editor behaves exactly as before until a
    // block selection exists. Its highlight is a decoration and it appends no
    // step, so it never dirties the note.
    blockSelectionPlugin(registry),
    // Directly after it, so a block this plugin marks is deleted by the next
    // press rather than marked again. It owns the caret at the edge of a block
    // that holds none, which the keymaps below have no position for.
    gapCursorPlugin(registry),
    inputTriggerPlugin(registry, scriptShortcutTriggers()),
    scriptAssistancePlugin(),
    autoLinkPlugin(),
    // Before every keymap and before the generic replace they fall through to:
    // it claims only a text range that spans two blocks.
    crossBlockRangePlugin(),
    controlCharTextInputGuard(),
    // Answers for one caret only, a caret in source, and declines every other,
    // so Tab keeps whatever meaning the keymaps below give it elsewhere.
    codeKeymap(),
    structureKeymap(),
    // Tab and Shift+Tab, which nothing else here binds. Beside the structural
    // keymap because it is one: inside a list the keys nest and lift an item,
    // and everywhere else they are swallowed, so Tab never hands focus to a
    // control sitting between the blocks.
    listNestingKeymap(),
    editorKeymap(),
    keymap(baseKeymap),
    invariantPipeline(registry),
    controlCharGuard(),
    // After the invariants: it reads the selection the repairs settled on, and
    // like them it appends rather than touching key dispatch.
    containerCaretGuard(),
    numberedListPlugin(),
    // Decoration only, like its list-numbering neighbour: it paints the header
    // surface on the cells a header row or column covers, computed from the
    // table's own flags, so it claims no key and never dirties the note.
    tableHeaderPlugin(),
    // Decoration only, and the only one here that reads the selection rather than the document:
    // it marks the image whose caption the caret is in, which is what reveals a caption that is
    // clipped for being empty. Editing only, since a note being read has no caret to follow.
    imageCaptionCaretPlugin(),
    // Another decoration-only neighbour: it colours source and nothing else, so
    // it claims no key, appends no step and never dirties the note.
    codeHighlightPlugin(),
    // Decoration only, like its neighbours: a placeholder on the focused empty
    // paragraph. It appends no step and claims no key, so it never dirties the
    // note or competes for input.
    slashHintPlugin(),
    columnLanesPlugin(),
    // Decoration only, driven by the gutter while a block is carried: the 40% source and the
    // lane wash. It appends no step and claims no key.
    dragMarksPlugin(),
    // A decoration plugin like the two around it: it paints match highlights and
    // claims Ctrl+F (so the browser's own find never opens). View-only, appending
    // no document step, so it never dirties the note or moves its version. Its
    // handleKeyDown claims only Ctrl+F, and Escape while find is open, neither of
    // which any earlier plugin takes.
    findPlugin(),
    // Escape reaches script formatting only after menus, block selection and
    // find have declined it. A plain selection still collapses below.
    scriptEscapeKeymap(),
    // The bottom of the Escape escalation: find closes first, a block selection
    // clears before that, and only a plain text range reaches this, which is why
    // it sits below both rather than with the other structural keys.
    collapseSelectionKeymap(),
    blockKeysPlugin(registry),
    // The last of the decoration-only neighbours: it underlines what the
    // proofreader flagged. Its apply only maps its set and installs answers a
    // meta brings in, so a chunked mount appending a thousand blocks at once
    // costs it a remap and nothing else.
    proofingPlugin(),
    columnSplitterPlugin(),
    blockIdentityPlugin(registry),
    // After identity: it matches list items across an edit by block id.
    listStartPlugin(),
    // Holds one number for one state, the position an equation was just
    // inserted at, so the atom's view knows to open its source card. It claims
    // no key, appends nothing and reads no document, so it takes no part in the
    // precedence this ordering describes.
    equationOpenOnInsert(),
    editorHistory(),
    historyBoundaryPlugin(),
    formattingToolbarPlugin(),
    // After the toolbar, whose plugin view is what publishes the link flyout
    // this one's Edit action reuses. It claims no key and appends no step; the
    // clicks it answers are taken on `view.dom` in the capture phase.
    linkInteractionPlugin(),
  ];
}

/**
 * Build the editable `EditorState` for a note's blocks.
 *
 * An empty block list seeds a single empty block rather than failing, a new note
 * is editable, not quarantined. Quarantine is reserved, exactly as on the read
 * path, for content the schema cannot represent, so an unreadable note is never
 * degraded into a blank editable document the autosave would then write over its
 * real bytes.
 */
export function buildNoteEditState(
  blocks: readonly Block[],
  services?: Partial<EditorServices>,
): NoteEditState {
  const { schema, registry, inline } = editorSchema();
  const mapper = createDocumentMapper(schema, registry);
  const result = mapper.toDoc(blocks);
  if (!result.ok) return { ok: false, reason: result.reason };
  return {
    ok: true,
    state: EditorState.create({ schema, doc: result.doc, plugins: editorPlugins(registry, inline, services) }),
    registry,
    mapper,
  };
}
