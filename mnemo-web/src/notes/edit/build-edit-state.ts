// The order in editorPlugins matters where plugins bind one key or append after another.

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
import { caretSyncPlugin } from '../editor/pipeline/caret-sync';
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
import { caretBlockDrawnPlugin } from '../editor/pipeline/caret-block-drawn';
import { columnLanesPlugin } from '../editor/pipeline/column-lanes';
import { slashHintPlugin } from '../editor/pipeline/slash-hint';
import { syncConflictPlugin } from '../editor/pipeline/sync-conflict';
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
import { databaseBlocksPlugin } from '../editor/commands/database-change';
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
import type { WindowingContext } from '../editor/windowing/context';
import { windowingActive } from '../editor/windowing/mode';
import { createWindowingContext, windowingPlugins } from '../editor/windowing/setup';
import type { InlineMapper } from '../editor/mapper/inline';
import type { Block } from '../model/types';

export type NoteEditState =
  | {
      readonly ok: true;
      readonly windowed: boolean;
      readonly state: EditorState;
      readonly registry: BlockRegistry;
      // Saving serializes through this mapper since a second one would compare node types against another schema.
      readonly mapper: DocumentMapper;
    }
  | { readonly ok: false; readonly reason: QuarantineReason };

// structureKeymap must precede baseKeymap. historyBoundaryPlugin must follow the repair plugins so their steps share one undo group.
export function editorPlugins(
  registry: BlockRegistry,
  inline: InlineMapper,
  services?: Partial<EditorServices>,
  windowing: WindowingContext | null = null,
): Plugin[] {
  return [
    // First so an event from a text input inside the editor never reaches the plugins below as a document edit.
    nestedInputGuard(),
    // Before every plugin that reads the selection on a key.
    caretSyncPlugin(),
    ...(windowing ? windowingPlugins(windowing) : []),
    trailingClickPlugin(),
    // Ahead of ProseMirror's drag handler so a text range cannot start a native move or copy.
    selectionDragPlugin(),
    imageClipboardPlugin(resolveServices(services)),
    clipboardPlugin(registry, inline, defaultPasteAssetSupport(resolveServices(services))),
    // Before every keymap so it takes the arrows and Enter while its menu is open.
    slashMenuPlugin(registry, { services: resolveServices(services) }),
    symbolPalettePlugin(),
    symbolPickerPlugin(),
    // Holds the services used when database blocks are deleted or duplicated. It handles no event.
    databaseBlocksPlugin(services?.databaseBlocks),
    // Its highlight appends no step.
    blockSelectionPlugin(registry),
    // Sits after the block selection so the next press deletes a marked block.
    gapCursorPlugin(registry),
    inputTriggerPlugin(registry, scriptShortcutTriggers()),
    // Runs after the input triggers so a closing space converts literal syntax first.
    scriptAssistancePlugin(),
    // Runs after the input triggers so a block marker such as `# ` converts before link completion sees the space.
    autoLinkPlugin(),
    // Claims only a text range that spans two blocks. It runs ahead of the keymaps and generic replace.
    crossBlockRangePlugin(),
    // Last of the text-input plugins so every trigger sees the character first.
    controlCharTextInputGuard(),
    codeKeymap(),
    structureKeymap(),
    listNestingKeymap(),
    editorKeymap(),
    keymap(baseKeymap),
    invariantPipeline(registry),
    controlCharGuard(),
    // Runs after the invariants so it reads the selection they leave.
    containerCaretGuard(),
    numberedListPlugin(),
    tableHeaderPlugin(),
    imageCaptionCaretPlugin(),
    codeHighlightPlugin(),
    slashHintPlugin(),
    // The bar over a copy that sync kept because two devices changed the same words. It is a decoration with
    // two buttons and handles no keys.
    syncConflictPlugin(),
    caretBlockDrawnPlugin(),
    columnLanesPlugin(),
    dragMarksPlugin(),
    findPlugin(),
    // Escape reaches script formatting after menus and block selection and find decline it.
    scriptEscapeKeymap(),
    // Runs after find and block selection. Only a plain text range reaches it.
    collapseSelectionKeymap(),
    blockKeysPlugin(registry),
    proofingPlugin(),
    columnSplitterPlugin(),
    blockIdentityPlugin(registry),
    // Runs after identity. It matches list items across an edit by block id.
    listStartPlugin(),
    equationOpenOnInsert(),
    editorHistory(),
    historyBoundaryPlugin(),
    formattingToolbarPlugin(),
    // Runs after the toolbar because the toolbar publishes the link flyout that the Edit action reuses.
    linkInteractionPlugin(),
  ];
}

// Quarantine is only for content the schema cannot represent.
interface BuildNoteOptions {
  /** Overrides the Notes.Windowing setting. Tests and the fuzz run use it. */
  readonly windowing?: boolean;
}

export function buildNoteEditState(
  blocks: readonly Block[],
  services?: Partial<EditorServices>,
  options: BuildNoteOptions = {},
): NoteEditState {
  const { schema, registry, inline } = editorSchema();
  const mapper = createDocumentMapper(schema, registry);
  const result = mapper.toDoc(blocks);
  if (!result.ok) return { ok: false, reason: result.reason };
  const windowed = options.windowing ?? windowingActive(result.doc.childCount);
  const windowing = windowed ? createWindowingContext(registry) : null;
  return {
    ok: true,
    windowed,
    state: EditorState.create({ schema, doc: result.doc, plugins: editorPlugins(registry, inline, services, windowing) }),
    registry,
    mapper,
  };
}
