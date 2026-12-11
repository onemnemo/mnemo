// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { trackDrag } from './drag-gesture';

const host = window as { __MNEMO_ENGINE__?: string };
const proto = HTMLElement.prototype as { setPointerCapture?: (id: number) => void };

beforeEach(() => {
  host.__MNEMO_ENGINE__ = 'chromium';
  proto.setPointerCapture = vi.fn();
});

afterEach(() => {
  delete host.__MNEMO_ENGINE__;
  delete proto.setPointerCapture;
});

const held = () => document.body.childElementCount;

it.each([
  ['the release', () => window.dispatchEvent(new Event('pointerup')), 'end'],
  ['Escape', () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })), 'abort'],
  ['the window losing focus', () => window.dispatchEvent(new Event('blur')), 'abort'],
])('holds the grabbing cursor on Chromium until %s', (_, finish, called) => {
  const handlers = { move: vi.fn(), end: vi.fn(), abort: vi.fn() };
  trackDrag({ ...handlers, grabbing: 1 });
  expect(held()).toBe(1);
  finish();
  expect(held()).toBe(0);
  expect(handlers.end).toHaveBeenCalledTimes(called === 'end' ? 1 : 0);
  expect(handlers.abort).toHaveBeenCalledTimes(called === 'abort' ? 1 : 0);
});

it('lets go when the owner stops the drag', () => {
  const stop = trackDrag({ move: vi.fn(), end: vi.fn(), abort: vi.fn(), grabbing: 1 });
  stop();
  expect(held()).toBe(0);
});
