// @vitest-environment jsdom

import { act, StrictMode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { EditorView } from 'prosemirror-view';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { DragPress } from '@/lib/dnd/usePointerDrag';

import { buildNoteEditState } from '../../edit/build-edit-state';
import { block, span } from '../mapper/fixtures';
import { resolveServices, toNodeViews } from '../view/nodeviews';
import { BlockGutter } from './BlockGutter';
import { pressBlockDrag, registerBlockDragPress } from './block-drag-bridge';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let view: EditorView | null = null;

function press(x: number, y: number): DragPress {
  return { button: 0, pointerType: 'mouse', pointerId: 1, clientX: x, clientY: y, target: null };
}

function move(x: number, y: number) {
  const event = new Event('pointermove') as Event & { clientX: number; clientY: number; pointerId: number };
  event.clientX = x;
  event.clientY = y;
  event.pointerId = 1;
  act(() => {
    window.dispatchEvent(event);
  });
}

function ghost(): string | null {
  return document.body.querySelector('.rounded-pop')?.textContent ?? null;
}

function mount() {
  const built = buildNoteEditState([
    block('Text', [span('one')]),
    block('Heading2', [span('two')]),
  ]);
  if (!built.ok) throw new Error('fixture did not build');
  const host = document.createElement('div');
  document.body.appendChild(host);
  view = new EditorView(host, {
    state: built.state,
    nodeViews: toNodeViews(built.registry, resolveServices()),
  });

  const chrome = document.createElement('div');
  document.body.appendChild(chrome);
  root = createRoot(chrome);
  act(() =>
    root?.render(
      <StrictMode>
        <BlockGutter view={view!} registry={built.registry} scrollRef={{ current: host }} />
      </StrictMode>,
    ),
  );
  return { view, registry: built.registry, chrome };
}

beforeEach(() => {
  // jsdom has no hit testing so the drag finds no anchor block.
  (document as Document & { elementFromPoint?: () => Element | null }).elementFromPoint = () => null;
});

afterEach(() => {
  if (root) act(() => root?.unmount());
  root = null;
  view?.destroy();
  view = null;
  document.body.replaceChildren();
});

describe('block drag bridge', () => {
  it('keeps the gutter reachable through a StrictMode double mount', () => {
    const mounted = mount();
    expect(pressBlockDrag(mounted.view, press(0, 0), 0)).toBe(true);
  });

  it('is gone once the gutter is', () => {
    const mounted = mount();
    act(() => root?.unmount());
    root = null;
    expect(pressBlockDrag(mounted.view, press(0, 0), 0)).toBe(false);
  });

  it('resolves the block at the position and drags it under its own name', () => {
    const mounted = mount();
    const pos = mounted.view.state.doc.child(0).nodeSize;
    act(() => {
      pressBlockDrag(mounted.view, press(0, 0), pos);
    });
    move(3, 3);
    expect(ghost()).toBeNull();

    move(60, 60);
    expect(ghost()).toBe('two');
  });

  it('takes the block from the position it was handed, not the last one hovered', () => {
    const mounted = mount();
    act(() => {
      pressBlockDrag(mounted.view, press(0, 0), 0);
    });
    move(60, 60);
    expect(ghost()).toBe('one');
  });

  it('withdraws only its own registration', () => {
    const mounted = mount();
    const first = () => undefined;
    const remove = registerBlockDragPress(mounted.view, first);
    const second = () => undefined;
    registerBlockDragPress(mounted.view, second);
    remove();
    expect(pressBlockDrag(mounted.view, press(0, 0), 0)).toBe(true);
  });
});
