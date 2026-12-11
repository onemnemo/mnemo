import type { EditorView } from 'prosemirror-view';
import { windowingOf } from './live-plugin';
import { indexOfSid } from './sid-index';

const byView = new WeakMap<EditorView, Map<string, object>>();

// State that changes a block's height is kept here by sid. A block that was a shell for a while then looks the
// same when it is live again. A note without windowing keeps the state in the block view. So does a block with no
// sid yet.
export function blockLocal<T extends object>(view: EditorView, sid: string, kind: string, initial: () => T): T {
  if (sid.length === 0 || !windowingOf(view)) return initial();
  let blocks = byView.get(view);
  if (!blocks) {
    blocks = new Map<string, object>();
    byView.set(view, blocks);
  }
  const key = `${sid}\u0000${kind}`;
  const known = blocks.get(key);
  if (known) return known as T;
  const made = initial();
  blocks.set(key, made);
  return made;
}

// Keeps a block live while it holds state that is lost when the view is rebuilt, such as an upload in flight or an
// open flyout. The returned function releases the pin.
function pinBlock(view: EditorView, sid: string, reason: string): () => void {
  const ctx = windowingOf(view);
  if (!ctx || sid.length === 0) return () => undefined;
  return ctx.pin(sid, reason, Math.max(0, indexOfSid(view.state.doc, sid, 0)));
}

interface BlockPin {
  /** Pins the block while `needed` holds, and moves the pin when the block's sid changes. */
  sync(sid: string, needed: boolean): void;
  release(): void;
}

// A block can get its sid after its view is built. The pin is taken once a sid exists and moves to the new key
// when the sid changes.
export function blockPin(view: EditorView, reason: string): BlockPin {
  let release: (() => void) | null = null;
  let pinned = '';
  const drop = () => {
    release?.();
    release = null;
  };
  return {
    sync(sid, needed) {
      if (release && (!needed || sid !== pinned)) drop();
      if (needed && sid.length > 0 && !release) {
        pinned = sid;
        release = pinBlock(view, sid, reason);
      }
    },
    release: drop,
  };
}
