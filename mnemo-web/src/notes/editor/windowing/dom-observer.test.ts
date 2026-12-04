// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { EditorState } from 'prosemirror-state';
import { EditorView } from 'prosemirror-view';
import { editorSchema } from '../schema';
import { domObserverOf, flushDomObserver, withObserverPaused } from './dom-observer';

function viewOf(): EditorView {
  const { schema } = editorSchema();
  const doc = schema.nodes.doc.createAndFill();
  if (!doc) throw new Error('no empty document');
  return new EditorView(document.body.appendChild(document.createElement('div')), {
    state: EditorState.create({ doc }),
  });
}

describe('the ProseMirror DOM observer', () => {
  // The windowing code reaches for these private members. A ProseMirror upgrade that renames one has to fail here.
  it('still has flush, stop and start', () => {
    const view = viewOf();
    const control = domObserverOf(view);
    expect(control).not.toBeNull();
    expect(typeof control?.flush).toBe('function');
    expect(typeof control?.stop).toBe('function');
    expect(typeof control?.start).toBe('function');
    view.destroy();
  });

  it('pauses the observer around a write and starts it again after a throw', () => {
    const view = viewOf();
    const control = domObserverOf(view)!;
    const stop = vi.spyOn(control, 'stop');
    const start = vi.spyOn(control, 'start');
    expect(() =>
      withObserverPaused(view, () => {
        throw new Error('boom');
      }),
    ).toThrow('boom');
    expect(stop).toHaveBeenCalledOnce();
    expect(start).toHaveBeenCalledOnce();
    view.destroy();
  });

  it('flushes only a focused view', () => {
    const view = viewOf();
    const flush = vi.spyOn(domObserverOf(view)!, 'flush');
    vi.spyOn(view, 'hasFocus').mockReturnValue(false);
    flushDomObserver(view);
    expect(flush).not.toHaveBeenCalled();
    vi.spyOn(view, 'hasFocus').mockReturnValue(true);
    flushDomObserver(view);
    expect(flush).toHaveBeenCalledOnce();
    view.destroy();
  });
});
