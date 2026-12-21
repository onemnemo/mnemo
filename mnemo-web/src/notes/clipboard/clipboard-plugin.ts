// Sits after the image-clipboard plugin because that plugin claims image files first.

import { Plugin } from 'prosemirror-state';
import { deleteSelection } from 'prosemirror-commands';
import type { EditorView } from 'prosemirror-view';

import type { BlockRegistry } from '../editor/registry/build';
import type { InlineMapper } from '../editor/mapper/inline';
import { createMarkdownSerializer } from '../editor/mapper/serialize-markdown';
import { asOwnUndoStep } from '../editor/history/boundaries';
import { buildDeleteSelected } from '../selection/delete-selected';
import { getBlockSelection } from '../selection/block-selection-plugin';
import { buildCopySlice } from './copy';
import { stashSlice } from './internal-buffer';
import { handleInternalPaste } from './paste';
import { pastePlaces, pastePlacesKey } from './paste-landing';
import { storePasteProgress, type PasteProgressReporter } from './paste-progress';
import type { PasteAssetSupport } from './stage-assets';
import { writeSliceToClipboard } from './write-clipboard';

// Omit support where uploads are impossible. Tests and read-only mounts are examples.
export function clipboardPlugin(
  registry: BlockRegistry,
  inline: InlineMapper,
  support?: PasteAssetSupport,
  progress: PasteProgressReporter = storePasteProgress,
): Plugin {
  const markdown = createMarkdownSerializer(registry, inline, { emptyParagraph: 'blank', splitRunsAtStarts: true });

  function writeSelection(view: EditorView, data: DataTransfer): boolean {
    if (view.composing) return false;
    const copy = buildCopySlice(view.state, registry);
    if (!copy) return false;

    const nonce = stashSlice(copy.slice, copy.mode);
    const content = copy.slice.content;
    // A text range copies plain text so no block prefix is added.
    const plainText =
      copy.mode === 'blocks'
        ? markdown.fragment(content)
        : content.textBetween(0, content.size, '\n');
    writeSliceToClipboard(view, data, copy.slice, nonce, plainText, copy.mode);
    return true;
  }

  return new Plugin({
    key: pastePlacesKey,
    state: pastePlaces,
    props: {
      handlePaste(view, event) {
        return handleInternalPaste(view, event.clipboardData, registry, support, progress);
      },
      handleDOMEvents: {
        copy(view, event) {
          if (!event.clipboardData) return false;
          if (!writeSelection(view, event.clipboardData)) return false;
          event.preventDefault();
          return true;
        },
        cut(view, event) {
          if (!event.clipboardData) return false;
          if (!writeSelection(view, event.clipboardData)) return false;
          event.preventDefault();

          const blockSelection = getBlockSelection(view.state);
          if (blockSelection.selected.size > 0) {
            const tr = buildDeleteSelected(view.state, registry, blockSelection.selected);
            if (tr) {
              view.dispatch(tr);
              view.focus();
            }
            return true;
          }
          // One undo step. This plugin claims the cut so the history boundary never sees it.
          deleteSelection(view.state, (tr) => view.dispatch(asOwnUndoStep(tr)));
          return true;
        },
      },
    },
  });
}
