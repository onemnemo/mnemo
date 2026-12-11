import { holdCursor } from '@/lib/dnd/hold-cursor';

// Escape is taken in the capture phase so the editor keeps the selection from the press.
export function trackDrag(handlers: {
  move: (event: PointerEvent) => void;
  end: (event: PointerEvent) => void;
  abort: () => void;
  /** The pressed pointer, when the grabbing cursor should hold for the drag. */
  grabbing?: number;
  /** Losing pointer capture on this element ends the drag as an abort. */
  capturedBy?: HTMLElement;
}): () => void {
  const releaseCursor = handlers.grabbing === undefined ? null : holdCursor('grabbing', handlers.grabbing);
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
