// HTML does not reparse losslessly. The exact slice goes as JSON in a private type.

import type { Slice } from 'prosemirror-model';
import type { EditorView } from 'prosemirror-view';

import type { ClipboardMode } from './internal-buffer';

export const MNEMO_CLIPBOARD_MIME = 'text/_mnemo-blocks-v1';
export const MNEMO_NONCE_ATTR = 'data-mnemo-nonce';
export const MNEMO_MODE_ATTR = 'data-mnemo-mode';

export interface ClipPayload {
  readonly v: 1;
  readonly nonce: string;
  readonly mode: ClipboardMode;
  readonly slice: unknown;
}

export function writeSliceToClipboard(
  view: EditorView,
  data: DataTransfer,
  slice: Slice,
  nonce: string,
  plainText: string,
  mode: ClipboardMode,
): void {
  const payload: ClipPayload = { v: 1, nonce, mode, slice: slice.toJSON() };

  const serialized = view.serializeForClipboard(slice);
  serialized.dom.setAttribute(MNEMO_NONCE_ATTR, nonce);
  serialized.dom.setAttribute(MNEMO_MODE_ATTR, mode);
  const html = serialized.dom.outerHTML;

  data.setData('text/html', html);
  data.setData('text/plain', plainText);
  try {
    data.setData(MNEMO_CLIPBOARD_MIME, JSON.stringify(payload));
  } catch {
    // Engines that refuse the private type still get the nonce from text/html.
  }
}
