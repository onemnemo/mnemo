// @vitest-environment jsdom

/**
 * The symbol picker over a real editor: how it opens, what a pick leaves in
 * the note, and where the caret goes afterwards.
 */

import { act } from 'react';
import { EditorView } from 'prosemirror-view';
import { TextSelection } from 'prosemirror-state';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { useKeybindStore } from '@/keybinds/store';

import { buildNoteEditState } from '../../edit/build-edit-state';
import { block, span } from '../mapper/fixtures';
import { undo } from '../history';
import { openInsertMenu } from '../slash';
import { openSymbolPicker, SYMBOL_PICKER_ACTION } from './picker';
import { readRecentSymbols } from './recent';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const views: EditorView[] = [];

beforeAll(() => {
  (document as Document & { elementFromPoint: () => Element | null }).elementFromPoint = () => null;
});

beforeEach(() => {
  localStorage.clear();
  useKeybindStore.getState().setKeybinds([]);
});

afterEach(() => {
  while (views.length > 0) views.pop()!.destroy();
  document.body.replaceChildren();
});

function mount(text = 'hello'): EditorView {
  const result = buildNoteEditState([block('Text', [span(text)])]);
  if (!result.ok) throw new Error(result.reason.message);
  const root = document.createElement('div');
  document.body.appendChild(root);
  const view = new EditorView(root, { state: result.state });
  views.push(view);
  view.dispatch(view.state.tr.setSelection(TextSelection.atEnd(view.state.doc)));
  return view;
}

function dialog(): HTMLElement | null {
  return document.querySelector<HTMLElement>('[role="dialog"]');
}

function field(): HTMLInputElement {
  const input = dialog()?.querySelector('input');
  if (!input) throw new Error('picker is not open');
  return input;
}

function type(text: string): void {
  const input = field();
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
  act(() => {
    setter?.call(input, text);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

function press(key: string, init: KeyboardEventInit = {}): void {
  act(() => {
    field().dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init }));
  });
}

function open(view: EditorView): void {
  act(() => {
    openSymbolPicker(view);
  });
}

function chord(view: EditorView): boolean {
  const event = new KeyboardEvent('keydown', { key: '*', code: 'Digit8', ctrlKey: true, shiftKey: true, bubbles: true, cancelable: true });
  let handled = false;
  act(() => {
    handled = view.someProp('handleKeyDown', (f) => f(view, event)) === true;
  });
  return handled;
}

describe('opening', () => {
  it('opens on the caret with the search field focused and the groups drawn', () => {
    const view = mount();
    open(view);
    expect(dialog()).not.toBeNull();
    expect(document.activeElement).toBe(field());
    expect(dialog()?.querySelectorAll('button[aria-pressed]').length).toBeGreaterThan(5);
    expect(dialog()?.querySelectorAll('[data-cell]').length).toBeGreaterThan(100);
  });

  it('opens on its chord', () => {
    const view = mount();
    expect(chord(view)).toBe(true);
    expect(dialog()).not.toBeNull();
  });

  it('leaves the chord alone when it is unbound in the settings', () => {
    const view = mount();
    useKeybindStore.getState().setKeybinds([
      { actionId: SYMBOL_PICKER_ACTION, namespace: 'editor', scope: 'Local', enabled: false, bindings: [] },
    ] as never);
    expect(chord(view)).toBe(false);
    expect(dialog()).toBeNull();
  });

  it('follows a rebound chord', () => {
    const view = mount();
    useKeybindStore.getState().setKeybinds([
      {
        actionId: SYMBOL_PICKER_ACTION,
        namespace: 'editor',
        scope: 'Local',
        enabled: true,
        bindings: [{ kind: 'Chord', chord: 'Primary+Shift+K' }],
      },
    ] as never);
    expect(chord(view)).toBe(false);
  });

  it('does not open in a code line', () => {
    const result = buildNoteEditState([block('Code', [span('x')], { kind: 'code', language: 'ts', source: 'x' })]);
    if (!result.ok) throw new Error('fixture');
    const root = document.createElement('div');
    document.body.appendChild(root);
    const view = new EditorView(root, { state: result.state });
    views.push(view);
    view.dispatch(view.state.tr.setSelection(TextSelection.atEnd(view.state.doc)));
    expect(openSymbolPicker(view)).toBe(false);
  });
});

describe('picking', () => {
  it('Enter inserts the first match, closes, and remembers it', () => {
    const view = mount();
    open(view);
    type('omega');
    press('Enter');
    expect(view.state.doc.textContent).toBe('helloω');
    expect(dialog()).toBeNull();
    expect(readRecentSymbols()[0]).toBe('omega');
    expect(view.hasFocus() || document.activeElement === view.dom).toBe(true);
  });

  it('Shift+Enter inserts and keeps it open for a run', () => {
    const view = mount();
    open(view);
    type('alpha');
    press('Enter', { shiftKey: true });
    press('Enter', { shiftKey: true });
    expect(view.state.doc.textContent).toBe('helloαα');
    expect(dialog()).not.toBeNull();
  });

  it('the arrow keys walk the grid and Enter takes the cell they land on', () => {
    const view = mount();
    open(view);
    press('ArrowRight');
    press('ArrowRight');
    press('ArrowDown');
    const cell = dialog()?.querySelector<HTMLElement>('[data-on]');
    expect(cell?.dataset.cell).toBe('11');
    const char = cell?.textContent ?? '';
    press('Enter');
    expect(view.state.doc.textContent).toBe(`hello${char}`);
  });

  it('is its own undo step', () => {
    const view = mount();
    open(view);
    type('pi');
    press('Enter');
    undo(view.state, view.dispatch);
    expect(view.state.doc.textContent).toBe('hello');
  });

  it('draws the character, its name and its LaTeX name in the footer', () => {
    const view = mount();
    open(view);
    type('omega');
    const footer = dialog()?.lastElementChild;
    expect(footer?.textContent).toContain('ω');
    expect(footer?.textContent).toContain('\\omega');
  });

  it('says so when nothing matches', () => {
    const view = mount();
    open(view);
    type('qqqqqq');
    expect(dialog()?.textContent).toContain('SymbolPickerEmpty');
    press('Enter');
    expect(view.state.doc.textContent).toBe('hello');
  });
});

describe('leaving', () => {
  it('Escape closes it and puts the caret back', () => {
    const view = mount();
    const before = view.state.selection.from;
    open(view);
    press('Escape');
    expect(dialog()).toBeNull();
    expect(view.state.selection.from).toBe(before);
    expect(view.state.doc.textContent).toBe('hello');
  });

  it('a press outside closes it', async () => {
    const view = mount();
    open(view);
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 10));
    });
    act(() => {
      document.body.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
      document.body.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(dialog()).toBeNull();
  });

  it('is removed with the editor', () => {
    const view = mount();
    open(view);
    act(() => {
      views.pop()!.destroy();
    });
    expect(dialog()).toBeNull();
  });
});

describe('what a screen reader is told', () => {
  it('points the search field at the cell the cursor is on', () => {
    const view = mount();
    open(view);
    press('ArrowRight');
    const active = field().getAttribute('aria-activedescendant');
    const cell = active ? document.getElementById(active) : null;
    expect(field().getAttribute('role')).toBe('combobox');
    expect(cell?.getAttribute('role')).toBe('option');
    expect(cell?.getAttribute('aria-selected')).toBe('true');
    expect(cell?.dataset.cell).toBe('1');
  });
});

describe('an input method', () => {
  it('Enter while composing does not insert', () => {
    const view = mount();
    open(view);
    type('omega');
    press('Enter', { isComposing: true });
    press('Enter', { keyCode: 229 });
    expect(view.state.doc.textContent).toBe('hello');
    expect(dialog()).not.toBeNull();
  });
});

describe('opened from the insert menu', () => {
  const anchor = { top: 10, bottom: 30, left: 10, right: 30 };

  function openFromMenu(view: EditorView): void {
    act(() => {
      openInsertMenu(view, anchor, 0);
    });
    const menuField = document.querySelector<HTMLInputElement>('.notes-slash-menu:not([data-hidden]) input');
    if (!menuField) throw new Error('menu is not open');
    act(() => {
      menuField.value = 'Symbol';
      menuField.dispatchEvent(new Event('input', { bubbles: true }));
      menuField.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    });
  }

  it('makes no paragraph until a symbol is picked', () => {
    const view = mount();
    openFromMenu(view);
    expect(dialog()).not.toBeNull();
    expect(view.state.doc.childCount).toBe(1);
  });

  it('Escape leaves the note untouched', () => {
    const view = mount();
    openFromMenu(view);
    press('Escape');
    expect(view.state.doc.childCount).toBe(1);
    expect(view.state.doc.textContent).toBe('hello');
  });

  it('a pick adds the paragraph and the character as one undo step', () => {
    const view = mount();
    openFromMenu(view);
    type('omega');
    press('Enter');
    expect(view.state.doc.childCount).toBe(2);
    expect(view.state.doc.child(1).textContent).toBe('ω');
    undo(view.state, view.dispatch);
    expect(view.state.doc.childCount).toBe(1);
  });
});
