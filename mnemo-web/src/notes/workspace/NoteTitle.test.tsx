// @vitest-environment jsdom
import { act, StrictMode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { TitleProofing } from '../proofing/useTitleProofing';

import { NoteTitle } from './NoteTitle';

let root: Root | null = null;
let container: HTMLDivElement | null = null;

function mount(props: Parameters<typeof NoteTitle>[0]): HTMLHeadingElement {
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => root!.render(<StrictMode><NoteTitle {...props} /></StrictMode>));
  return container.querySelector('h1')!;
}

afterEach(() => {
  act(() => root?.unmount());
  container?.remove();
  root = null;
  container = null;
});

function type(el: HTMLHeadingElement, text: string): void {
  el.focus();
  el.textContent = text;
}

function press(el: HTMLHeadingElement, key: string, init: KeyboardEventInit = {}): void {
  act(() => {
    el.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init }));
  });
}

describe('NoteTitle', () => {
  it('shows the saved title and the placeholder attribute', () => {
    const el = mount({ title: 'Cells', placeholder: 'Untitled note', onCommit: () => {} });
    expect(el.textContent).toBe('Cells');
    expect(el.getAttribute('data-placeholder')).toBe('Untitled note');
  });

  it('leaves a stored "Untitled" as real text', () => {
    const el = mount({ title: 'Untitled', placeholder: 'Untitled', onCommit: () => {} });
    expect(el.textContent).toBe('Untitled');
  });

  it('shows only the placeholder for an empty title', () => {
    const el = mount({ title: '', placeholder: 'Untitled', onCommit: () => {} });
    expect(el.textContent).toBe('');
    expect(el.className).toContain('empty:before:text-ink-4');
  });

  it('commits the trimmed text on blur, and only when it changed', () => {
    const onCommit = vi.fn();
    const el = mount({ title: 'Cells', placeholder: '', onCommit });
    type(el, '  Cells  ');
    act(() => el.blur());
    expect(onCommit).not.toHaveBeenCalled();
    type(el, ' Cell biology ');
    act(() => el.blur());
    expect(onCommit).toHaveBeenCalledWith('Cell biology');
  });

  it('commits an empty title when the name is cleared', () => {
    const onCommit = vi.fn();
    const el = mount({ title: 'Cells', placeholder: '', onCommit });
    type(el, '   ');
    act(() => el.blur());
    expect(onCommit).toHaveBeenCalledWith('');
    expect(el.childNodes.length).toBe(0);
  });

  it('drops the leftover <br> when the last character is deleted', () => {
    const el = mount({ title: 'C', placeholder: '', onCommit: () => {} });
    act(() => {
      el.focus();
      el.replaceChildren(document.createElement('br'));
      el.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(el.childNodes.length).toBe(0);
  });

  it('leaves Ctrl+Enter to the page', () => {
    const onCommit = vi.fn();
    const el = mount({ title: 'Cells', placeholder: '', onCommit });
    type(el, '');
    const event = new KeyboardEvent('keydown', { key: 'Enter', ctrlKey: true, bubbles: true, cancelable: true });
    act(() => void el.dispatchEvent(event));
    expect(event.defaultPrevented).toBe(false);
    expect(onCommit).not.toHaveBeenCalled();
    act(() => el.blur());
    expect(onCommit).toHaveBeenCalledWith('');
  });

  it('commits once when Enter lets go of the focused field', () => {
    const onCommit = vi.fn();
    const el = mount({ title: 'Cells', placeholder: '', onCommit });
    type(el, 'Cell biology');
    press(el, 'Enter');
    expect(onCommit).toHaveBeenCalledTimes(1);
  });

  it('commits on Enter and hands the caret on', () => {
    const onCommit = vi.fn();
    const onEnter = vi.fn();
    const el = mount({ title: '', placeholder: '', onCommit, onEnter });
    type(el, 'Named');
    press(el, 'Enter');
    expect(onCommit).toHaveBeenCalledWith('Named');
    expect(onEnter).toHaveBeenCalledTimes(1);
  });

  it('leaves the Enter and Escape of an input method to it', () => {
    const onCommit = vi.fn();
    const onEnter = vi.fn();
    const el = mount({ title: 'Cells', placeholder: '', onCommit, onEnter });
    type(el, 'half');
    press(el, 'Enter', { keyCode: 229 });
    press(el, 'Escape', { isComposing: true });
    expect(el.textContent).toBe('half');
    expect(document.activeElement).toBe(el);
    expect(onCommit).not.toHaveBeenCalled();
    expect(onEnter).not.toHaveBeenCalled();
  });

  it('puts the saved title back on Escape without committing', () => {
    const onCommit = vi.fn();
    const el = mount({ title: 'Cells', placeholder: '', onCommit });
    type(el, 'Typo');
    press(el, 'Escape');
    expect(el.textContent).toBe('Cells');
    expect(onCommit).not.toHaveBeenCalled();
  });

  it('does not replace the text under a caret when the saved title changes', () => {
    const el = mount({ title: 'Cells', placeholder: '', onCommit: () => {} });
    type(el, 'Cells and');
    act(() => root!.render(<StrictMode><NoteTitle title="Cells" placeholder="" onCommit={() => {}} /></StrictMode>));
    expect(el.textContent).toBe('Cells and');
    act(() => el.blur());
    act(() => root!.render(<StrictMode><NoteTitle title="Saved" placeholder="" onCommit={() => {}} /></StrictMode>));
    expect(el.textContent).toBe('Saved');
  });

  it('takes a rename from elsewhere on blur when nothing was typed', () => {
    const onCommit = vi.fn();
    const el = mount({ title: 'Cells', placeholder: '', onCommit });
    act(() => el.focus());
    act(() => root!.render(<StrictMode><NoteTitle title="Renamed" placeholder="" onCommit={onCommit} /></StrictMode>));
    expect(el.textContent).toBe('Cells');
    act(() => el.blur());
    expect(onCommit).not.toHaveBeenCalled();
    expect(el.textContent).toBe('Renamed');
  });

  it('keeps typed text over a rename from elsewhere', () => {
    const onCommit = vi.fn();
    const el = mount({ title: 'Cells', placeholder: '', onCommit });
    act(() => type(el, 'Mine'));
    act(() => root!.render(<StrictMode><NoteTitle title="Renamed" placeholder="" onCommit={onCommit} /></StrictMode>));
    act(() => el.blur());
    expect(onCommit).toHaveBeenCalledExactlyOnceWith('Mine');
    expect(el.textContent).toBe('Mine');
  });

  it('keeps the old title typed back while the save before it is still on its way', () => {
    const onCommit = vi.fn();
    const el = mount({ title: 'Cells', placeholder: '', onCommit });
    act(() => type(el, 'Mine'));
    act(() => el.blur());
    act(() => el.focus());
    act(() => root!.render(<StrictMode><NoteTitle title="Mine" placeholder="" onCommit={onCommit} /></StrictMode>));
    act(() => type(el, 'Cells'));
    act(() => el.blur());
    expect(onCommit).toHaveBeenLastCalledWith('Cells');
    expect(el.textContent).toBe('Cells');
  });

  it('saves the old title typed back before the save before it has come back', () => {
    const onCommit = vi.fn();
    const el = mount({ title: 'Cells', placeholder: '', onCommit });
    act(() => type(el, 'Mine'));
    act(() => el.blur());
    act(() => el.focus());
    act(() => type(el, 'Cells'));
    act(() => el.blur());
    expect(onCommit.mock.calls).toEqual([['Mine'], ['Cells']]);
  });

  it('commits again on blur when a save made while focused did not take', () => {
    const onCommit = vi.fn();
    const el = mount({ title: 'Cells', placeholder: '', onCommit });
    act(() => type(el, 'Mine'));
    // The spelling menu saves without leaving the field, as this Enter does while blur is held back.
    vi.spyOn(el, 'blur').mockImplementationOnce(() => undefined);
    press(el, 'Enter');
    expect(onCommit).toHaveBeenCalledTimes(1);
    act(() => el.blur());
    expect(onCommit).toHaveBeenCalledTimes(2);
  });

  it('commits again on the next blur when a save did not take', () => {
    const onCommit = vi.fn();
    const el = mount({ title: 'Cells', placeholder: '', onCommit });
    act(() => type(el, 'Mine'));
    act(() => el.blur());
    act(() => el.focus());
    act(() => el.blur());
    expect(onCommit).toHaveBeenCalledTimes(2);
  });

  it('keeps the typed text and the focus when proofing turns on and off', () => {
    const onCommit = vi.fn();
    const checked = { text: 'Cells', issues: [], actions: {} } as unknown as TitleProofing;
    const render = (proofing: TitleProofing | null) =>
      act(() =>
        root!.render(
          <StrictMode>
            <NoteTitle title="Cells" placeholder="" onCommit={onCommit} proofing={proofing} />
          </StrictMode>,
        ),
      );
    const el = mount({ title: 'Cells', placeholder: '', onCommit });
    type(el, 'Cell biology');
    render(checked);
    expect(container!.querySelector('h1')).toBe(el);
    expect(el.textContent).toBe('Cell biology');
    expect(document.activeElement).toBe(el);
    render(null);
    expect(container!.querySelector('h1')).toBe(el);
    expect(el.textContent).toBe('Cell biology');
    expect(onCommit).not.toHaveBeenCalled();
    act(() => el.blur());
    expect(onCommit).toHaveBeenCalledWith('Cell biology');
  });
});
