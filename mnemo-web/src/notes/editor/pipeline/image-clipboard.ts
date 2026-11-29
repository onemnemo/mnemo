// Blocks are inserted only once storage has the files so no block points at a missing asset.

import { Plugin, TextSelection } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';
import type { Node as PMNode } from 'prosemirror-model';
import type { EditorServices } from '../registry/types';
import { asOwnUndoStep } from '../history';
import { createDropLine, dropLineBox, dropRowIndex } from './file-drop-line';

const IMAGE_TYPES = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/bmp']);

const IMAGE_CARD = '.notes-image-card';

export function imageFiles(data: DataTransfer | null): File[] {
  if (!data) return [];
  return Array.from(data.files).filter((file) => IMAGE_TYPES.has(file.type));
}

// Files are withheld until the drop so this reads the item list.
// An untyped file item counts since some sources report no type mid-drag.
export function dragCarriesImages(data: DataTransfer | null): boolean {
  if (!data) return false;
  const files = Array.from(data.items).filter((item) => item.kind === 'file');
  if (files.length > 0) return files.some((item) => item.type === '' || IMAGE_TYPES.has(item.type));
  return Array.from(data.types).includes('Files');
}

function topLevelBoundaryAfter(doc: PMNode, pos: number): number {
  const clamped = Math.max(0, Math.min(pos, doc.content.size));
  const $pos = doc.resolve(clamped);
  return $pos.depth === 0 ? clamped : $pos.after(1);
}

function insertUploaded(view: EditorView, assetIds: readonly string[], requestedPos: number): void {
  const { image, line } = view.state.schema.nodes;
  if (!image || !line) return;

  // The document can change during the upload so the boundary is computed from the current doc.
  const boundary = topLevelBoundaryAfter(view.state.doc, requestedPos);
  const nodes = assetIds.map((assetId) => image.create({ path: assetId }, line.create()));

  const tr = view.state.tr.insert(boundary, nodes);
  const size = nodes.reduce((sum, node) => sum + node.nodeSize, 0);
  tr.setSelection(TextSelection.near(tr.doc.resolve(boundary + size - 1), -1));
  view.dispatch(asOwnUndoStep(tr).scrollIntoView());
}

export function uploadAndInsert(
  view: EditorView,
  services: EditorServices,
  files: readonly File[],
  requestedPos: number,
): void {
  // A failed upload drops out alone so one oversized file does not stop the others.
  void Promise.all(files.map((file) => services.uploadAsset(file).catch(() => null))).then(
    (results) => {
      const assetIds = results.filter((id): id is string => id !== null);
      if (assetIds.length === 0 || view.isDestroyed) return;
      insertUploaded(view, assetIds, requestedPos);
    },
  );
}

export function imageClipboardPlugin(services: EditorServices): Plugin {
  const line = createDropLine();

  const boundaryAt = (view: EditorView, event: DragEvent): number | null => {
    const at = view.posAtCoords({ left: event.clientX, top: event.clientY });
    if (!at) return null;
    return dropRowIndex(view.state.doc, at.pos);
  };

  return new Plugin({
    view() {
      return {
        destroy() {
          line.destroy();
        },
      };
    },
    props: {
      // Files win over HTML on paste since a copied image's img fragment would hotlink a remote server.
      handlePaste(view, event) {
        const files = imageFiles(event.clipboardData);
        if (files.length === 0) return false;
        event.preventDefault();
        uploadAndInsert(view, services, files, view.state.selection.head);
        return true;
      },
      handleDrop(view, event) {
        line.hide();
        const files = imageFiles(event.dataTransfer);
        if (files.length === 0) return false;
        event.preventDefault();
        const drop = view.posAtCoords({ left: event.clientX, top: event.clientY });
        uploadAndInsert(view, services, files, drop?.pos ?? view.state.selection.head);
        return true;
      },
      handleDOMEvents: {
        // The window's drop guard stops navigation so this only draws the line and returns false.
        dragover(view, event) {
          if (!view.editable || !dragCarriesImages(event.dataTransfer)) return false;
          // An empty image block's card takes the drop. The line stays away.
          const target = event.target;
          if (target instanceof Element && target.closest(IMAGE_CARD)) {
            line.hide();
            return false;
          }
          const row = boundaryAt(view, event);
          const box = row === null ? null : dropLineBox(view.dom, row);
          if (box) line.show(box);
          else line.hide();
          return false;
        },
        dragleave(view, event) {
          // Moving between blocks fires a leave for the one behind so only leaving the document hides the line.
          const to = event.relatedTarget;
          if (to instanceof Node && view.dom.contains(to)) return false;
          line.hide();
          return false;
        },
      },
    },
  });
}
