// @vitest-environment jsdom

import { act, StrictMode, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { EditorView } from 'prosemirror-view';
import { useI18nStore } from '../../i18n/store';
import type { BlockRegistry } from '../editor/registry/build';
import { FindReplaceOverlay } from './FindReplaceOverlay';

const findState = vi.hoisted(() => ({
  open: true,
  query: '',
  replaceText: '',
  replaceOpen: false,
  caseSensitive: false,
  wholeWord: false,
  count: 0,
  activeIndex: -1,
  setQuery: vi.fn(),
  setReplaceText: vi.fn(),
  close: vi.fn(),
  next: vi.fn(),
  previous: vi.fn(),
  toggleCaseSensitive: vi.fn(),
  toggleWholeWord: vi.fn(),
  toggleReplaceOpen: vi.fn(),
  replaceAll: vi.fn(),
  replaceCurrent: vi.fn(),
}));

vi.mock('./useNoteFind', () => ({
  useNoteFind: () => findState,
}));

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const BUNDLE = {
  NotesEditor: {
    FindAndReplaceLabel: 'Find and replace',
    FindTextPlaceholder: 'Find text',
    FindClose: 'Close',
    FindPreviousMatch: 'Previous match',
    FindNextMatch: 'Next match',
    FindMatchCaseLabel: 'Aa',
    FindMatchCaseTitle: 'Match case',
    FindWholeWordLabel: 'ab',
    FindWholeWordTitle: 'Match whole word',
    FindReplaceToggle: 'Replace',
    FindCountFormat: '{0} of {1}',
    FindNoResults: 'No results',
    ReplaceWithPlaceholder: 'Replace with',
    FindReplaceAll: 'Replace all',
    FindReplaceCurrent: 'Replace',
  },
};

const OTHER_BUNDLE = {
  NotesEditor: {
    ...BUNDLE.NotesEditor,
    FindAndReplaceLabel: 'Suchen und ersetzen',
    FindTextPlaceholder: 'Text suchen',
    FindReplaceToggle: 'Ersetzen',
  },
};

let container: HTMLElement;
let root: Root;

beforeEach(() => {
  vi.clearAllMocks();
  findState.open = true;
  findState.replaceOpen = false;
  findState.query = '';
  findState.count = 0;
  findState.activeIndex = -1;
  useI18nStore.setState({ bundle: BUNDLE });
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  useI18nStore.setState({ bundle: {} });
});

function mount(node: ReactNode): void {
  act(() => root.render(<StrictMode>{node}</StrictMode>));
}

function fakeView(): EditorView {
  const dom = document.createElement('div');
  container.appendChild(dom);
  return { dom } as unknown as EditorView;
}

const registry = {} as BlockRegistry;

describe('the find/replace overlay', () => {
  it('renders every chrome string from the active bundle, not a literal', () => {
    mount(<FindReplaceOverlay view={fakeView()} registry={registry} />);

    const root_ = container.querySelector('.notes-find-replace') as HTMLElement;
    expect(root_.getAttribute('aria-label')).toBe('Find and replace');
    expect(container.querySelector('.notes-find-input')?.getAttribute('placeholder')).toBe('Find text');
    expect(container.querySelector('[aria-label="Close"]')).not.toBeNull();
    expect(container.querySelector('[aria-label="Previous match"]')).not.toBeNull();
    expect(container.querySelector('[aria-label="Next match"]')).not.toBeNull();
    expect(container.querySelector('.notes-find-chip[title="Match case"]')?.textContent).toBe('Aa');
    expect(container.querySelector('.notes-find-chip[title="Match whole word"]')?.textContent).toBe('ab');
    const toggle = container.querySelector('.notes-find-toggle');
    expect(toggle?.textContent).toBe('Replace');
    expect(toggle?.getAttribute('aria-expanded')).toBe('false');
    expect(container.querySelector('.notes-find-replace-input')).toBeNull();
  });

  it('shows the replace row with replaceOpen', () => {
    findState.replaceOpen = true;
    mount(<FindReplaceOverlay view={fakeView()} registry={registry} />);

    expect(container.querySelector('.notes-find-toggle')?.getAttribute('aria-expanded')).toBe('true');
    expect(container.querySelector('.notes-find-replace-input')?.getAttribute('placeholder')).toBe('Replace with');
    const actions = container.querySelectorAll('.notes-find-action');
    expect(actions[0]?.textContent).toBe('Replace');
    expect(actions[1]?.textContent).toBe('Replace all');
  });

  it('moves the caret to the replacement when the replace row opens', () => {
    const view = fakeView();
    mount(<FindReplaceOverlay view={view} registry={registry} />);
    expect(document.activeElement).toBe(container.querySelector('.notes-find-input'));
    findState.replaceOpen = true;
    mount(<FindReplaceOverlay view={view} registry={registry} />);
    expect(document.activeElement).toBe(container.querySelector('.notes-find-replace-input'));
  });

  it('leaves the Enter and Escape of an input method to it', () => {
    findState.replaceOpen = true;
    mount(<FindReplaceOverlay view={fakeView()} registry={registry} />);
    const press = (field: string, key: string, init: KeyboardEventInit) =>
      act(() => {
        container.querySelector(field)?.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init }));
      });
    for (const field of ['.notes-find-input', '.notes-find-replace-input']) {
      press(field, 'Enter', { keyCode: 229 });
      press(field, 'Escape', { isComposing: true });
    }
    expect(findState.next).not.toHaveBeenCalled();
    expect(findState.replaceCurrent).not.toHaveBeenCalled();
    expect(findState.close).not.toHaveBeenCalled();
    press('.notes-find-replace-input', 'Enter', {});
    expect(findState.replaceCurrent).toHaveBeenCalledOnce();
  });

  it('counts the current match and marks a query with no matches', () => {
    findState.query = 'enzyme';
    findState.count = 3;
    findState.activeIndex = 1;
    mount(<FindReplaceOverlay view={fakeView()} registry={registry} />);
    expect(container.querySelector('.notes-find-count')?.textContent).toBe('2 of 3');
    expect(container.querySelector('[aria-label="Next match"]')?.hasAttribute('disabled')).toBe(false);

    findState.count = 0;
    findState.activeIndex = -1;
    mount(<FindReplaceOverlay view={fakeView()} registry={registry} />);
    expect(container.querySelector('.notes-find-count')?.textContent).toBe('No results');
    expect(container.querySelector('[aria-label="Next match"]')?.hasAttribute('disabled')).toBe(true);
  });

  it('follows a language switch without a remount', () => {
    mount(<FindReplaceOverlay view={fakeView()} registry={registry} />);
    expect(container.querySelector('.notes-find-input')?.getAttribute('placeholder')).toBe('Find text');

    act(() => useI18nStore.setState({ bundle: OTHER_BUNDLE }));

    expect(container.querySelector('.notes-find-input')?.getAttribute('placeholder')).toBe('Text suchen');
    const root_ = container.querySelector('.notes-find-replace') as HTMLElement;
    expect(root_.getAttribute('aria-label')).toBe('Suchen und ersetzen');
  });

  it('falls back to the key itself when a bundle has no entry, same as useT everywhere else', () => {
    useI18nStore.setState({ bundle: {} });
    mount(<FindReplaceOverlay view={fakeView()} registry={registry} />);

    expect(container.querySelector('.notes-find-input')?.getAttribute('placeholder')).toBe('FindTextPlaceholder');
  });
});
