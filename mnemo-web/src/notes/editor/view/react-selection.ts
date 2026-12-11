// Before every commit React saves the selection of the focused editable element by walking all its nodes. That
// takes about 16 ms per commit in a long note. ProseMirror restores its own selection. The root therefore reports
// to React's check that it is not editable.
export function hideFromReactSelection(root: HTMLElement): void {
  const native = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'contentEditable');
  if (!native?.set) return;
  Object.defineProperty(root, 'contentEditable', { configurable: true, get: () => 'inherit', set: native.set });
}
