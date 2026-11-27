import { holdGrabbingCursor } from '../chrome/drag-cursor';

/**
 * The listener set a pointer drag runs on, and the two ways out of one.
 *
 * A drag previews on the element it moves and puts the pre-drag shape back before committing the
 * released one, so a gesture that ends any other way has to run that rollback or the element is
 * left in a shape nobody asked for and the window listeners outlive it. `abort` is that rollback:
 * it answers a lost pointer (the window taking the gesture, a cancelled touch), the window losing
 * focus and Escape.
 *
 * Escape is taken in the capture phase and stopped there, ahead of the editor's own Escape
 * handler, so ending a drag does not also drop the selection the press that started it made.
 */
export function trackDrag(handlers: {
  move: (event: PointerEvent) => void;
  /** The pointer was released: commit whatever the drag arrived at. */
  end: (event: PointerEvent) => void;
  /** The gesture was lost or cancelled: put the pre-drag shape back. */
  abort: () => void;
  /** Keep the grabbing cursor over everything while the drag runs. */
  grabbing?: boolean;
  /** An element holding pointer capture for the drag, whose losing it ends the drag as an abort. */
  capturedBy?: HTMLElement;
}): () => void {
  const releaseCursor = handlers.grabbing ? holdGrabbingCursor() : null;
  function stop(): void {
    releaseCursor?.();
    window.removeEventListener('pointermove', handlers.move);
    window.removeEventListener('pointerup', onUp);
    window.removeEventListener('pointercancel', onAbort);
    window.removeEventListener('blur', onAbort);
    handlers.capturedBy?.removeEventListener('lostpointercapture', onAbort);
    window.removeEventListener('keydown', onKey, true);
  }

  function onUp(event: PointerEvent): void {
    stop();
    handlers.end(event);
  }

  function onAbort(): void {
    stop();
    handlers.abort();
  }

  function onKey(event: KeyboardEvent): void {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    onAbort();
  }

  window.addEventListener('pointermove', handlers.move);
  window.addEventListener('pointerup', onUp);
  window.addEventListener('pointercancel', onAbort);
  window.addEventListener('blur', onAbort);
  handlers.capturedBy?.addEventListener('lostpointercapture', onAbort);
  window.addEventListener('keydown', onKey, true);
  return stop;
}
