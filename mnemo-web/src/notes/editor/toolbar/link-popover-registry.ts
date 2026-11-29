import type { EditorView } from 'prosemirror-view';
import type { LinkPopoverHandle } from './link-popover';

const popovers = new WeakMap<EditorView, LinkPopoverHandle>();

export function registerLinkPopover(view: EditorView, handle: LinkPopoverHandle): void {
  popovers.set(view, handle);
}

export function unregisterLinkPopover(view: EditorView): void {
  popovers.delete(view);
}

export function linkPopoverFor(view: EditorView): LinkPopoverHandle | null {
  return popovers.get(view) ?? null;
}
