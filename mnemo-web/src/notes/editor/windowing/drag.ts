// A press on the scrollbar thumb moves scrollTop from the pointer, so a script write or a change in total height shows as a jump.
// While the thumb is held, height the editor loses is given back by a spacer after it, so the total never gets shorter under the pointer.

// Two scrolls in a row this many viewports long, with no input of any kind and no change in the total height, are taken for a thumb drag whose press was not seen.
// One long scroll is a jump made by script, such as find or the heading index.
const JUMP_VIEWPORTS = 1;
const JUMP_PAIR_MS = 120;
const INPUT_QUIET_MS = 400;
const INFERRED_END_MS = 250;
// The end of a press on the thumb is normally a pointer event. This is the backstop if none arrives.
const HELD_END_MS = 4000;

export interface ThumbDrag {
  active(): boolean;
  /** Called by the owner for every scroll event of the scroller. */
  noteScroll(): void;
  destroy(): void;
}

export interface ThumbDragOptions {
  readonly scroller: HTMLElement;
  /** The editor element. The spacer goes right after it. */
  readonly editor: HTMLElement;
  onStart(): void;
  onEnd(): void;
}

const INPUT_EVENTS = ['wheel', 'keydown', 'touchstart', 'pointerdown'] as const;

export function attachThumbDrag(options: ThumbDragOptions): ThumbDrag {
  const { scroller, editor } = options;
  let active = false;
  let pressed = false;
  let lastTop = scroller.scrollTop;
  let lastInput = -Infinity;
  let lastJump = -Infinity;
  let lastJumpHeight = 0;
  let idleTimer: ReturnType<typeof setTimeout> | undefined;
  let spacer: HTMLElement | null = null;
  let sizeObserver: ResizeObserver | null = null;

  const editorHeight = () => editor.getBoundingClientRect().height;

  function openSpacer(): void {
    const start = editorHeight();
    spacer = document.createElement('div');
    spacer.setAttribute('aria-hidden', 'true');
    spacer.style.cssText = 'height:0;pointer-events:none;overflow-anchor:none';
    editor.after(spacer);
    sizeObserver = new ResizeObserver(() => {
      if (spacer) spacer.style.height = `${String(Math.max(0, start - editorHeight()))}px`;
    });
    sizeObserver.observe(editor);
  }

  function closeSpacer(): void {
    sizeObserver?.disconnect();
    sizeObserver = null;
    spacer?.remove();
    spacer = null;
  }

  function begin(held: boolean): void {
    if (active) return;
    active = true;
    pressed = held;
    // A drag inferred from scrolling has no press to hold the total for.
    if (held) openSpacer();
    options.onStart();
    armIdle();
  }

  function finish(): void {
    if (!active) return;
    active = false;
    pressed = false;
    clearTimeout(idleTimer);
    closeSpacer();
    options.onEnd();
  }

  function armIdle(): void {
    clearTimeout(idleTimer);
    idleTimer = setTimeout(finish, pressed ? HELD_END_MS : INFERRED_END_MS);
  }

  function inGutter(event: PointerEvent): boolean {
    if (event.target !== scroller || event.button !== 0) return false;
    const gutter = scroller.offsetWidth - scroller.clientWidth;
    if (gutter <= 0) return false;
    return event.clientX >= scroller.getBoundingClientRect().right - gutter;
  }

  function onPointerDown(event: PointerEvent): void {
    lastInput = performance.now();
    if (inGutter(event)) {
      if (active) {
        pressed = true;
        armIdle();
      } else begin(true);
    }
  }

  function onInput(): void {
    lastInput = performance.now();
  }

  function onRelease(): void {
    if (active && pressed) finish();
  }

  function onMove(event: PointerEvent): void {
    // A move with no button down ends a press whose release was not delivered.
    if (active && pressed && event.buttons === 0) finish();
  }

  for (const type of INPUT_EVENTS) window.addEventListener(type, onInput, { capture: true, passive: true });
  scroller.addEventListener('pointerdown', onPointerDown, true);
  window.addEventListener('pointerup', onRelease, true);
  window.addEventListener('pointercancel', onRelease, true);
  window.addEventListener('mouseup', onRelease, true);
  window.addEventListener('blur', onRelease);
  window.addEventListener('pointermove', onMove, true);

  return {
    active: () => active,
    noteScroll() {
      const top = scroller.scrollTop;
      const jump = Math.abs(top - lastTop);
      lastTop = top;
      if (active) {
        armIdle();
        return;
      }
      const now = performance.now();
      if (jump <= JUMP_VIEWPORTS * scroller.clientHeight || now - lastInput <= INPUT_QUIET_MS) return;
      if (now - lastJump <= JUMP_PAIR_MS && scroller.scrollHeight === lastJumpHeight) begin(false);
      lastJump = now;
      lastJumpHeight = scroller.scrollHeight;
    },
    destroy() {
      clearTimeout(idleTimer);
      closeSpacer();
      active = false;
      for (const type of INPUT_EVENTS) window.removeEventListener(type, onInput, true);
      scroller.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('pointerup', onRelease, true);
      window.removeEventListener('pointercancel', onRelease, true);
      window.removeEventListener('mouseup', onRelease, true);
      window.removeEventListener('blur', onRelease);
      window.removeEventListener('pointermove', onMove, true);
    },
  };
}
