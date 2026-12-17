// @vitest-environment jsdom

// No bundle loads in tests. Labels therefore render as their translation keys.

import { act, StrictMode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { EditorView } from 'prosemirror-view';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { getBlockSelection, setBlockSelection } from '../../selection/block-selection-plugin';
import { buildNoteEditState } from '../../edit/build-edit-state';
import { block, span } from '../mapper/fixtures';
import { resolveServices, toNodeViews } from '../view/nodeviews';
import { ImageChrome } from './ImageChrome';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let view: EditorView | null = null;

function mount(align = 'left', options: { missingPos?: boolean; caption?: string; frameWidth?: number } = {}) {
  const built = buildNoteEditState([
    block('Text', [span('before')]),
    block('Image', [span(options.caption ?? '')], { kind: 'image', path: 'a.png', alt: '', width: 0, align, crop: null }),
  ]);
  if (!built.ok) throw new Error('fixture did not build');

  const editorHost = document.createElement('div');
  document.body.appendChild(editorHost);
  view = new EditorView(editorHost, {
    state: built.state,
    nodeViews: toNodeViews(built.registry, resolveServices()),
  });

  const pos = view.state.doc.child(0).nodeSize;
  const onAlign = vi.fn();
  // The toolbar measures the picture frame it sits in.
  const frame = document.createElement('div');
  frame.className = 'notes-image-frame';
  if (options.frameWidth !== undefined) Object.defineProperty(frame, 'clientWidth', { value: options.frameWidth });
  const host = document.createElement('div');
  frame.appendChild(host);
  document.body.appendChild(frame);
  root = createRoot(host);
  act(() =>
    root?.render(
      <StrictMode>
        <ImageChrome
          view={view!}
          registry={built.registry}
          services={resolveServices()}
          node={view!.state.doc.child(1)}
          getPos={() => (options.missingPos ? undefined : pos)}
          onAlign={onAlign}
        />
      </StrictMode>,
    ),
  );
  return { host, onAlign };
}

function buttons(host: HTMLElement): HTMLButtonElement[] {
  return [...host.querySelectorAll('button')];
}

afterEach(() => {
  if (root) act(() => root?.unmount());
  root = null;
  view?.destroy();
  view = null;
  document.body.replaceChildren();
});

describe('ImageChrome', () => {
  it('draws the alignments, then crop, caption and download, then delete, none of them a tab stop', () => {
    const { host } = mount();
    const labels = buttons(host).map((button) => button.getAttribute('aria-label'));
    expect(labels).toEqual([
      'ImageAlignLeftTooltip',
      'ImageAlignCenterTooltip',
      'ImageAlignRightTooltip',
      'ImageCrop',
      'ImageFlyoutCaption',
      'ImageDownload',
      'ImageFlyoutDelete',
    ]);
    expect(buttons(host).every((button) => button.tabIndex === -1)).toBe(true);
    expect(buttons(host).every((button) => button.dataset.tooltip === button.getAttribute('aria-label'))).toBe(true);
  });

  it('presses the alignment the picture already has, and asks for another on a click', () => {
    const { host, onAlign } = mount('center');
    const pressed = buttons(host)
      .slice(0, 3)
      .map((button) => button.getAttribute('aria-pressed'));
    expect(pressed).toEqual(['false', 'true', 'false']);

    act(() => {
      buttons(host)[2].dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(onAlign).toHaveBeenCalledWith('right');
  });

  it('deletes the picture from its own button', () => {
    const { host } = mount();
    act(() => {
      buttons(host).at(-1)!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(view!.state.doc.childCount).toBe(1);
    expect(view!.state.doc.textContent).toBe('before');
  });

  it('opens the caption from its button but never removes one that is there', () => {
    const { host } = mount('left', { caption: 'Figure 1' });
    const caption = buttons(host).find((button) => button.getAttribute('aria-label') === 'ImageFlyoutCaption')!;
    act(() => {
      caption.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    act(() => {
      caption.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(view!.state.doc.child(1).textContent).toBe('Figure 1');
  });

  it('deletes only this picture when a block selection also holds other blocks', () => {
    const { host } = mount();
    const sids = [0, 1].map((index) => String(view!.state.doc.child(index).attrs.sid));
    act(() => {
      setBlockSelection(view!, { selected: new Set(sids), anchorSid: sids[0] });
    });
    expect(getBlockSelection(view!.state).selected.size).toBe(2);
    act(() => {
      buttons(host).at(-1)!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(view!.state.doc.childCount).toBe(1);
    expect(view!.state.doc.textContent).toBe('before');
  });

  it('folds the alignments into one menu on a narrow picture, then keeps only align and delete', () => {
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        disconnect() {}
      },
    );
    const labelsAt = (frameWidth: number) => {
      const mounted = mount('left', { frameWidth });
      const toolbar = mounted.host.firstElementChild as HTMLElement;
      const labels = toolbar.hidden ? null : buttons(mounted.host).map((button) => button.getAttribute('aria-label'));
      act(() => root?.unmount());
      root = null;
      view?.destroy();
      view = null;
      document.body.replaceChildren();
      return labels;
    };
    expect(labelsAt(200)).toEqual(['ImageAlign', 'ImageCrop', 'ImageFlyoutCaption', 'ImageDownload', 'ImageFlyoutDelete']);
    expect(labelsAt(130)).toEqual(['ImageAlign', 'ImageFlyoutDelete']);
    expect(labelsAt(90)).toBeNull();
    vi.unstubAllGlobals();
  });

  it('does nothing for a picture the document cannot locate', () => {
    const { host } = mount('left', { missingPos: true });
    act(() => {
      buttons(host).at(-1)!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(view!.state.doc.childCount).toBe(2);
  });
});
