import type { EditorView } from 'prosemirror-view';

// ProseMirror keeps its observer on a private field. Nothing here works if it moves, so a test pins the names.
export interface ObserverControl {
  flush(): void;
  stop(): void;
  start(): void;
}

export function domObserverOf(view: EditorView): ObserverControl | null {
  const control = (view as unknown as { domObserver?: Partial<ObserverControl> }).domObserver;
  if (!control || typeof control.flush !== 'function' || typeof control.stop !== 'function' || typeof control.start !== 'function') {
    return null;
  }
  return control as ObserverControl;
}

// Reads a selection change the browser made but ProseMirror has not seen yet. A render that follows would put its older selection back.
export function flushDomObserver(view: EditorView): void {
  if (!view.hasFocus()) return;
  domObserverOf(view)?.flush();
}

// A write under view.dom outside a transaction reads as an edit unless the observer is paused.
export function withObserverPaused(view: EditorView, run: () => void): void {
  const control = domObserverOf(view);
  control?.stop();
  try {
    run();
  } finally {
    control?.start();
  }
}
