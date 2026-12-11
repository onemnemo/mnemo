// Before every commit React saves the selection of the focused editable element so it can put it back.
// It does that by walking every node of the element, which costs a long note about 16 ms per commit.
// ProseMirror restores its own selection, so the root answers React's check as if it were not editable.
export function hideFromReactSelection(root: HTMLElement): void {
  const native = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'contentEditable');
  if (!native?.set) return;
  Object.defineProperty(root, 'contentEditable', { configurable: true, get: () => 'inherit', set: native.set });
}
