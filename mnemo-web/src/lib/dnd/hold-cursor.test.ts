// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const engine = vi.hoisted(() => ({ name: 'chromium' }));
vi.mock('@/lib/engine', () => ({ resolveRenderEngine: () => engine.name }));

import { DRAGGING_CLASS, restoreTextSelection, suppressTextSelection } from './drag-select';
import { HOLD_CURSOR_CLASS, holdCursor } from './hold-cursor';

const root = document.documentElement;
const proto = HTMLElement.prototype as { setPointerCapture?: (id: number) => void };

beforeEach(() => {
  engine.name = 'chromium';
});

afterEach(() => {
  restoreTextSelection();
  delete proto.setPointerCapture;
  document.body.replaceChildren();
});

describe('holding a cursor', () => {
  it('captures the pointer on Chromium and leaves the root alone', () => {
    const capture = vi.fn();
    proto.setPointerCapture = capture;
    const release = holdCursor('grabbing', 7);

    expect(capture).toHaveBeenCalledWith(7);
    expect((document.body.lastElementChild as HTMLElement).style.cursor).toBe('grabbing');
    expect(root.classList.contains(HOLD_CURSOR_CLASS)).toBe(false);

    release();
    expect(document.body.childElementCount).toBe(0);
  });

  it('falls back to the class when the pointer cannot be captured', () => {
    proto.setPointerCapture = () => {
      throw new DOMException('no pointer', 'NotFoundError');
    };
    const release = holdCursor('col-resize', 7);

    expect(document.body.childElementCount).toBe(0);
    expect(root.classList.contains(HOLD_CURSOR_CLASS)).toBe(true);
    release();
    expect(root.classList.contains(HOLD_CURSOR_CLASS)).toBe(false);
  });

  it('keeps the class until the last holder lets go', () => {
    engine.name = 'webkit';
    const first = holdCursor('grabbing', 1);
    const second = holdCursor('grabbing', 1);
    first();
    first();
    expect(root.classList.contains(HOLD_CURSOR_CLASS)).toBe(true);
    second();
    expect(root.classList.contains(HOLD_CURSOR_CLASS)).toBe(false);
  });
});

describe('holding back text selection on Chromium', () => {
  const allowed = (type: string) => document.body.dispatchEvent(new Event(type, { bubbles: true, cancelable: true }));

  it('cancels the events that grow a selection until the drag ends', () => {
    suppressTextSelection();
    suppressTextSelection();
    expect(document.body.classList.contains(DRAGGING_CLASS)).toBe(false);
    expect([allowed('mousemove'), allowed('selectstart')]).toEqual([false, false]);

    restoreTextSelection();
    expect([allowed('mousemove'), allowed('selectstart')]).toEqual([true, true]);
  });
});
