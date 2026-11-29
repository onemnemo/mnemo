// Chromium refuses `execCommand('paste')` for web content so paste reads the async clipboard API.

import type { EditorState } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';

import { getBlockSelection } from '../../selection/block-selection-plugin';

function isUsableType(type: string): boolean {
  return type === 'text/plain' || type === 'text/html' || type.startsWith('image/');
}

/** A block selection is excluded since it leaves the DOM caret collapsed and execCommand would copy nothing. */
export function hasClipboardSelection(state: EditorState): boolean {
  return !state.selection.empty && getBlockSelection(state).selected.size === 0;
}

/** The command acts on the focused element so focus and the command share one task. */
export function runClipboardVerb(view: EditorView, verb: 'copy' | 'cut'): boolean {
  view.focus();
  return document.execCommand(verb);
}

/** WKWebView shows its own paste confirmation on Apple platforms so there is no row there. Read at call time so tests can pin the platform. */
export function canPasteFromMenu(): boolean {
  if (typeof navigator === 'undefined') return false;
  if (/Mac|iPhone|iPad|iPod/.test(navigator.platform || navigator.userAgent)) return false;
  return (
    typeof navigator.clipboard?.read === 'function' &&
    typeof DataTransfer === 'function' &&
    typeof ClipboardEvent === 'function'
  );
}

/** A refused or empty clipboard is not dispatched since an unclaimed paste would wait on a hidden element. */
export async function runPasteVerb(view: EditorView): Promise<boolean> {
  const data = await readClipboardTransfer();
  if (!data) return false;

  view.focus();
  const event = new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true });
  // A claimed paste is one that was prevented.
  return !view.dom.dispatchEvent(event);
}

async function readClipboardTransfer(): Promise<DataTransfer | null> {
  let items: readonly ClipboardItem[];
  try {
    items = await navigator.clipboard.read();
  } catch {
    return null;
  }

  const data = new DataTransfer();
  let carried = false;
  for (const item of items) {
    for (const type of item.types) {
      if (!isUsableType(type)) continue;
      try {
        const blob = await item.getType(type);
        if (type.startsWith('image/')) {
          data.items.add(new File([blob], `clipboard.${type.slice('image/'.length)}`, { type }));
        } else {
          data.setData(type, await blob.text());
        }
        carried = true;
      } catch {
        // One unreadable type does not stop the rest from pasting.
      }
    }
  }
  return carried ? data : null;
}
