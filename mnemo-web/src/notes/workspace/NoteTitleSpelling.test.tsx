// @vitest-environment jsdom

/**
 * The title is painted with the CSS Custom Highlight API and answers its own right-click,
 * because it holds no markup a mark could live in. jsdom has neither the API nor layout,
 * so both are stood in for here: a highlight registry, and a client rect that reads one
 * ten-pixel column per character.
 */

import { act, StrictMode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';

import type { ProofingIssue } from '../proofing/types';
import type { TitleProofing, TitleProofingActions } from '../proofing/useTitleProofing';
import { NoteTitle } from './NoteTitle';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const TITLE = 'How to recieve mail';

function issue(text: string, tone: 'error' | 'unknown' = 'error', from = TITLE): ProofingIssue {
  const start = from.indexOf(text);
  return { start, end: start + text.length, text, kind: 'spelling', tone };
}

let container: HTMLDivElement;
let root: Root;
let highlights: Map<string, { ranges: Range[] }>;
let actions: TitleProofingActions;
let onCommit: Mock<(title: string) => void>;

function proofingOf(issues: readonly ProofingIssue[], text = TITLE): TitleProofing {
  return { text, issues, actions };
}

function render(props: { title?: string; proofing: TitleProofing | null }) {
  act(() =>
    root.render(
      <StrictMode>
        <NoteTitle title={props.title ?? TITLE} placeholder="" onCommit={onCommit} proofing={props.proofing} />
      </StrictMode>,
    ),
  );
}

const heading = () => container.querySelector('h1')!;
const textOf = (el: Element) => (el.textContent ?? '').replace(/\s+/g, ' ').trim();
const labels = () => [...document.querySelectorAll("[role='menuitem']")].map(textOf);
const row = (label: string) =>
  [...document.querySelectorAll("[role='menuitem']")].find((el) => textOf(el) === label) as HTMLElement;
const painted = (name: string) => highlights.get(name)?.ranges.map((range) => range.toString()) ?? [];

async function settle() {
  await act(async () => {
    await Promise.resolve();
  });
}

function rightClickAt(x: number) {
  act(() => {
    heading().dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: x, clientY: 5 }));
  });
}

function caretIn(word: string) {
  const text = heading().firstChild!;
  const at = TITLE.indexOf(word) + 1;
  const range = document.createRange();
  range.setStart(text, at);
  range.collapse(true);
  const selection = window.getSelection()!;
  selection.removeAllRanges();
  selection.addRange(range);
}

function press(init: KeyboardEventInit) {
  const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });
  act(() => {
    heading().dispatchEvent(event);
  });
  return event;
}

beforeEach(() => {
  highlights = new Map();
  vi.stubGlobal('CSS', { highlights });
  vi.stubGlobal(
    'Highlight',
    class {
      ranges: Range[];
      constructor(...ranges: Range[]) {
        this.ranges = ranges;
      }
    },
  );
  Range.prototype.getClientRects = function (this: Range) {
    const left = this.startOffset * 10;
    const width = this.toString().length * 10;
    const rect = { left, right: left + width, top: 0, bottom: 20, width, height: 20, x: left, y: 0 };
    return [rect] as unknown as DOMRectList;
  };
  Range.prototype.getBoundingClientRect = function (this: Range) {
    return this.getClientRects()[0] as DOMRect;
  };
  document.execCommand = vi.fn((command: string, _ui?: boolean, value?: string) => {
    const range = window.getSelection()!.getRangeAt(0);
    range.deleteContents();
    if (command === 'insertText') range.insertNode(document.createTextNode(value ?? ''));
    heading().dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  });
  actions = {
    fixes: () => [{ replacement: 'receive' }],
    suggest: vi.fn(async () => [{ replacement: 'receive' }]),
    addToDictionary: vi.fn(async () => undefined),
    ignoreInNote: vi.fn(async () => undefined),
  };
  onCommit = vi.fn<(title: string) => void>();
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
  Reflect.deleteProperty(document, 'execCommand');
});

describe('NoteTitle spelling', () => {
  it('paints each flagged word under the highlight of its tone', () => {
    render({ proofing: proofingOf([issue('recieve'), issue('mail', 'unknown')]) });
    expect(painted('mnemo-title-proof-error')).toEqual(['recieve']);
    expect(painted('mnemo-title-proof-unknown')).toEqual(['mail']);
  });

  it('clears the marks once the answer no longer flags the word', () => {
    render({ proofing: proofingOf([issue('recieve')]) });
    render({ proofing: proofingOf([]) });
    expect(highlights.size).toBe(0);
  });

  it('drops the marks on the first edit and paints none while the text differs', () => {
    render({ proofing: proofingOf([issue('recieve')]) });
    const el = heading();
    el.focus();
    act(() => {
      el.textContent = 'How to recieve';
      el.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(highlights.size).toBe(0);
    render({ proofing: proofingOf([issue('recieve')]) });
    expect(highlights.size).toBe(0);
  });

  it('paints nothing and opens nothing where the API is missing', () => {
    vi.stubGlobal('CSS', {});
    render({ proofing: proofingOf([issue('recieve')]) });
    expect(highlights.size).toBe(0);
    rightClickAt(100);
    expect(labels()).toEqual([]);
  });

  it('opens the spelling rows on a right click over a flagged word', async () => {
    render({ proofing: proofingOf([issue('recieve')]) });
    rightClickAt(100);
    await settle();
    expect(labels()).toEqual(['receive', 'ProofingAddToDictionary', 'ProofingIgnoreInNote']);
  });

  it('does nothing on a right click off a flagged word', () => {
    render({ proofing: proofingOf([issue('recieve')]) });
    rightClickAt(5);
    expect(labels()).toEqual([]);
  });

  it('replaces the word through the browser and saves the title', async () => {
    render({ proofing: proofingOf([issue('recieve')]) });
    rightClickAt(100);
    await settle();
    act(() => row('receive').click());

    expect(document.execCommand).toHaveBeenCalledWith('insertText', false, 'receive');
    expect(heading().textContent).toBe('How to receive mail');
    expect(onCommit).toHaveBeenCalledWith('How to receive mail');
  });

  it('adds the word to the dictionary and ignores it in the note', async () => {
    render({ proofing: proofingOf([issue('recieve')]) });
    rightClickAt(100);
    await settle();
    act(() => row('ProofingAddToDictionary').click());
    expect(actions.addToDictionary).toHaveBeenCalledWith(expect.objectContaining({ text: 'recieve' }));

    rightClickAt(100);
    await settle();
    act(() => row('ProofingIgnoreInNote').click());
    expect(actions.ignoreInNote).toHaveBeenCalledWith(expect.objectContaining({ text: 'recieve' }));
  });

  it('opens the menu on Alt+Enter with the caret in the word, before the Enter commit', async () => {
    render({ proofing: proofingOf([issue('recieve')]) });
    const el = heading();
    el.focus();
    caretIn('recieve');
    const event = press({ key: 'Enter', altKey: true });
    await settle();

    expect(event.defaultPrevented).toBe(true);
    expect(labels()).toContain('ProofingAddToDictionary');
    expect(document.activeElement).not.toBeNull();
  });

  it('opens the menu on Shift+F10 with the caret in the word', async () => {
    render({ proofing: proofingOf([issue('recieve')]) });
    heading().focus();
    caretIn('recieve');
    press({ key: 'F10', shiftKey: true });
    await settle();
    expect(labels()).toContain('ProofingIgnoreInNote');
  });

  it('leaves Alt+Enter to commit when the caret is not in a flagged word', () => {
    render({ proofing: proofingOf([issue('recieve')]) });
    heading().focus();
    caretIn('How');
    const event = press({ key: 'Enter', altKey: true });
    expect(event.defaultPrevented).toBe(true);
    expect(labels()).toEqual([]);
  });
  it('puts the marks back when Escape restores the saved title', () => {
    render({ proofing: proofingOf([issue('recieve')]) });
    const el = heading();
    el.focus();
    act(() => {
      el.textContent = 'How to';
      el.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(highlights.size).toBe(0);
    press({ key: 'Escape' });
    expect(painted('mnemo-title-proof-error')).toEqual(['recieve']);
  });

  it('puts the marks back when an emptied field falls back to the saved title', () => {
    render({ proofing: proofingOf([issue('recieve')]) });
    const el = heading();
    el.focus();
    act(() => {
      el.textContent = '';
      el.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(highlights.size).toBe(0);
    act(() => el.blur());
    expect(painted('mnemo-title-proof-error')).toEqual(['recieve']);
  });

  it('opens a long press on a flagged word and ignores one off it', () => {
    vi.useFakeTimers();
    try {
      render({ proofing: proofingOf([issue('recieve')]) });
      const touch = (x: number) => {
        const event = new Event('pointerdown', { bubbles: true, cancelable: true });
        Object.assign(event, { pointerType: 'touch', clientX: x, clientY: 5, button: 0 });
        act(() => {
          heading().dispatchEvent(event);
        });
        return event;
      };
      expect(touch(5).defaultPrevented).toBe(false);
      act(() => {
        vi.advanceTimersByTime(1000);
      });
      expect(labels()).toEqual([]);

      act(() => {
        const up = new Event('pointerup', { bubbles: true });
        Object.assign(up, { pointerType: 'touch' });
        heading().dispatchEvent(up);
      });
      expect(touch(100).defaultPrevented).toBe(false);
      act(() => {
        vi.advanceTimersByTime(1000);
      });
      expect(labels()).toContain('ProofingAddToDictionary');
    } finally {
      vi.useRealTimers();
    }
  });

  it('opens no menu when nothing is checking the note', () => {
    render({ proofing: null });
    rightClickAt(100);
    expect(labels()).toEqual([]);
  });

  it('closes the menu back to no word, so the next open starts clean', async () => {
    render({ proofing: proofingOf([issue('recieve')]) });
    rightClickAt(100);
    await settle();
    act(() => {
      document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    });
    await settle();
    expect(labels()).toEqual([]);
  });

  it('shares the two highlights between titles and clears each on unmount', () => {
    render({ proofing: proofingOf([issue('recieve')]) });
    const other = document.createElement('div');
    document.body.appendChild(other);
    const otherRoot = createRoot(other);
    const second = 'Teh plan';
    act(() =>
      otherRoot.render(<NoteTitle title={second} placeholder="" onCommit={onCommit} proofing={proofingOf([issue('Teh', 'error', second)], second)} />),
    );
    expect(painted('mnemo-title-proof-error').sort()).toEqual(['Teh', 'recieve']);

    act(() => otherRoot.unmount());
    expect(painted('mnemo-title-proof-error')).toEqual(['recieve']);
    other.remove();

    act(() => root.unmount());
    expect(highlights.size).toBe(0);
    root = createRoot(container);
  });
});
