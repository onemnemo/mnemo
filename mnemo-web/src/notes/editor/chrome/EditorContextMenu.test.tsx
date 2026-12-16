// @vitest-environment jsdom

import { act, StrictMode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { TextSelection } from 'prosemirror-state';
import { EditorView } from 'prosemirror-view';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { buildNoteEditState } from '../../edit/build-edit-state';
import { liveSegmentIds, locatedIssueFor } from '../../proofing/fixtures';
import type { ProofingActions } from '../../proofing/proofing-actions';
import { installMenuTrigger } from '../../proofing/menu-trigger';
import { proofingKey } from '../../proofing/proofing-plugin';
import { setBlockSelection } from '../../selection/block-selection-plugin';
import { block, span } from '../mapper/fixtures';
import { resolveServices, toNodeViews } from '../view/nodeviews';
import { EditorContextMenu } from './EditorContextMenu';
import { recordImagePress, takeImagePress } from './image-press';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let view: EditorView | null = null;

interface Mounted {
  readonly surface: Element;
  readonly view: EditorView;
  posOf(index: number): number;
  sidOf(index: number): string;
  markWord(word: string): HTMLElement;
}

function mount(
  selectIndex: number | null,
  coordsIndex: number | null = selectIndex,
  proofing: ProofingActions | null = null,
): Mounted {
  const built = buildNoteEditState([
    block('Text', [span('prose here')]),
    block('Image', [span('')], { kind: 'image', path: 'a.png', alt: '', width: 0, align: 'left', crop: null }),
  ]);
  if (!built.ok) throw new Error('fixture did not build');

  const host = document.createElement('div');
  document.body.appendChild(host);
  view = new EditorView(host, {
    state: built.state,
    nodeViews: toNodeViews(built.registry, resolveServices()),
  });
  const mountedView = view;

  const posOf = (index: number): number => {
    let pos = 0;
    for (let i = 0; i < index; i++) pos += mountedView.state.doc.child(i).nodeSize;
    return pos;
  };
  const sidOf = (index: number): string => String(mountedView.state.doc.child(index).attrs.sid ?? '');

  if (selectIndex !== null) {
    const sid = sidOf(selectIndex);
    act(() => {
      setBlockSelection(mountedView, { selected: new Set([sid]), anchorSid: sid });
    });
  }
  // jsdom hit tests nothing so the coordinate is supplied.
  const coordsPos = coordsIndex === null ? null : posOf(coordsIndex);
  mountedView.posAtCoords = () => (coordsPos === null ? null : { pos: coordsPos + 1, inside: coordsPos });

  const chrome = document.createElement('div');
  document.body.appendChild(chrome);
  root = createRoot(chrome);
  act(() =>
    root?.render(
      <StrictMode>
        <EditorContextMenu view={mountedView} registry={built.registry} proofing={proofing}>
          <div data-testid="surface" />
        </EditorContextMenu>
      </StrictMode>,
    ),
  );

  const surface = chrome.querySelector('[data-testid="surface"]');
  if (!surface) throw new Error('the trigger did not render');
  surface.appendChild(host);

  const markWord = (word: string): HTMLElement => {
    const located = locatedIssueFor(mountedView.state.doc, sidOf(0), word);
    act(() => {
      mountedView.dispatch(
        mountedView.state.tr.setMeta(proofingKey, {
          type: 'answers',
          liveSegmentIds: liveSegmentIds(mountedView.state.doc),
          segmentIds: [located.issue.segmentId],
          issues: [located],
        }),
      );
    });
    const mark = mountedView.dom.querySelector('.proof-mark');
    if (!(mark instanceof HTMLElement)) throw new Error('the mark was not rendered');
    return mark;
  };

  return { surface, view: mountedView, posOf, sidOf, markWord };
}

function press(target: Element, button: number) {
  act(() => {
    target.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button, clientX: 10, clientY: 10 }));
  });
}

function contextMenu(target: Element): MouseEvent {
  const event = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 10, clientY: 10 });
  act(() => {
    target.dispatchEvent(event);
  });
  return event;
}

function rightClick(target: Element) {
  press(target, 2);
  contextMenu(target);
  // No bundle loads in a test. A translated label renders as its own key.
  return document.body.textContent ?? '';
}

function fakeActions(replacements: readonly string[]): ProofingActions {
  return {
    fixes: () => [],
    suggest: () => Promise.resolve(replacements.map((replacement) => ({ replacement }))),
    apply: vi.fn(),
    addToDictionary: vi.fn(() => Promise.resolve()),
    ignoreInNote: vi.fn(() => Promise.resolve()),
  };
}

function rows(): { label: string; disabled: boolean }[] {
  return Array.from(document.querySelectorAll('[role="menuitem"]')).map((item) => ({
    label: (item.textContent ?? '').replace(/\s+/g, ' ').trim(),
    disabled: item.hasAttribute('data-disabled'),
  }));
}

const labels = () => rows().map((row) => row.label);

// jsdom has no clipboard or platform so the Paste row is stubbed.
function allowPaste(): void {
  Object.defineProperty(navigator, 'platform', { value: 'Win32', configurable: true });
  Object.defineProperty(navigator, 'clipboard', {
    value: { read: () => Promise.resolve([]) },
    configurable: true,
  });
  Reflect.set(globalThis, 'DataTransfer', class {});
  Reflect.set(globalThis, 'ClipboardEvent', class {});
}

afterEach(() => {
  if (root) act(() => root?.unmount());
  root = null;
  view?.destroy();
  view = null;
  takeImagePress();
  document.body.replaceChildren();
  Reflect.deleteProperty(globalThis, 'DataTransfer');
  Reflect.deleteProperty(globalThis, 'ClipboardEvent');
  Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true });
  Object.defineProperty(navigator, 'platform', { value: '', configurable: true });
});

describe('EditorContextMenu', () => {
  it('offers the picture rows on a picture, in place of the generic block ones', () => {
    const text = rightClick(mount(1).surface);
    expect(text).toContain('ImageCropReposition');
    expect(text).toContain('ImageFlyoutReplace');
    expect(text).toContain('ImageAlign');
    expect(text).toContain('ImageSize');
    expect(text).toContain('ImageFlyoutDelete');
    expect(text).not.toContain('TurnInto');
    expect(text).not.toContain('MoveUp');
  });

  it('leaves every other block with the generic rows', () => {
    const text = rightClick(mount(0).surface);
    expect(text).toContain('MoveUp');
    expect(text).toContain('TurnInto');
    expect(text).not.toContain('ImageCropReposition');
  });

  it('draws turn-into as one radio group in four parts and converts the block on a pick', () => {
    const mounted = mount(0);
    rightClick(mounted.surface);
    const trigger = Array.from(document.querySelectorAll('[role="menuitem"]')).find(
      (item) => item.textContent?.includes('TurnInto') === true,
    );
    if (!trigger) throw new Error('no turn-into row');
    act(() => {
      trigger.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
    });

    const radios = Array.from(document.querySelectorAll<HTMLElement>('[role="menuitemradio"]'));
    expect(radios.map((item) => item.textContent?.trim())).toEqual([
      'Text', 'Heading1', 'Heading2', 'Heading3', 'BulletList', 'NumberedList', 'Checklist', 'Quote', 'Code',
    ]);
    expect(radios.map((item) => item.getAttribute('aria-checked'))).toEqual([
      'true', 'false', 'false', 'false', 'false', 'false', 'false', 'false', 'false',
    ]);
    expect(radios[0].closest('[role="group"]')?.querySelectorAll('[role="separator"]')).toHaveLength(3);

    act(() => {
      radios[1].click();
    });
    expect(mounted.view.state.doc.child(0).type.name).toBe('heading');
    expect(mounted.view.state.doc.child(0).attrs.level).toBe(1);
  });

  it('offers the picture rows on the press alone, with nothing selected', () => {
    const mounted = mount(null, null);
    recordImagePress({ pos: mounted.posOf(1), sid: mounted.sidOf(1) });
    const text = rightClick(mounted.surface);
    expect(text).toContain('ImageCropReposition');
    expect(text).not.toContain('MoveUp');
  });

  it('leaves the open mark off the surface, which would restyle the whole note', () => {
    allowPaste();
    const { surface } = mount(null, 0);
    rightClick(surface);
    expect(document.querySelector('[role="menu"]')).not.toBeNull();
    expect(surface.hasAttribute('data-state')).toBe(false);
  });

  it('answers a plain caret press with the clipboard rows, cut and copy greyed', () => {
    allowPaste();
    rightClick(mount(null, 0).surface);
    expect(rows()).toEqual([
      { label: 'Cut', disabled: true },
      { label: 'Copy', disabled: true },
      { label: 'Paste', disabled: false },
    ]);
  });

  it('offers all three over a text range', () => {
    allowPaste();
    const mounted = mount(null, 0);
    act(() => {
      mounted.view.dispatch(
        mounted.view.state.tr.setSelection(TextSelection.create(mounted.view.state.doc, 2, 5)),
      );
    });
    rightClick(mounted.surface);
    expect(rows()).toEqual([
      { label: 'Cut', disabled: false },
      { label: 'Copy', disabled: false },
      { label: 'Paste', disabled: false },
    ]);
  });

  it('opens nothing on a caret press where the row cannot be offered', () => {
    rightClick(mount(null, 0).surface);
    expect(rows()).toHaveLength(0);
  });

  it('offers paste on a block selection', () => {
    allowPaste();
    const text = rightClick(mount(0).surface);
    expect(labels()).toContain('Paste');
    expect(text).toContain('MoveUp');
  });

  it('leaves paste off a picture', () => {
    allowPaste();
    const mounted = mount(null, null);
    recordImagePress({ pos: mounted.posOf(1), sid: mounted.sidOf(1) });
    rightClick(mounted.surface);
    expect(labels()).toContain('ImageCropReposition');
    expect(labels()).not.toContain('Paste');
  });

  it('leads with suggestions, the two word actions and a separator on a marked word', async () => {
    allowPaste();
    const actions = fakeActions(['proses', 'prose', 'pros', 'prone', 'probe', 'prowse']);
    const mounted = mount(null, 0, actions);
    const mark = mounted.markWord('prose');

    press(mark, 2);
    contextMenu(mark);
    await act(() => Promise.resolve());

    expect(labels()).toEqual([
      'proses',
      'prose',
      'pros',
      'prone',
      'probe',
      'ProofingAddToDictionary',
      'ProofingIgnoreInNote',
      'Cut',
      'Copy',
      'Paste',
    ]);
    expect(document.querySelectorAll('[role="separator"]')).toHaveLength(1);
  });

  it('shows the fixes that came with the issue before the checker answers', () => {
    const actions: ProofingActions = {
      ...fakeActions([]),
      fixes: () => [{ replacement: 'seeded' }],
      suggest: () => new Promise(() => undefined),
    };
    const mounted = mount(null, 0, actions);
    const mark = mounted.markWord('prose');

    press(mark, 2);
    contextMenu(mark);

    expect(labels()).toContain('seeded');
    expect(labels()).not.toContain('ProofingSuggestionsLoading');
  });

  it('does not show the previous words suggestions on the next one', async () => {
    const answers = new Map<string, (list: { replacement: string }[]) => void>();
    const actions: ProofingActions = {
      ...fakeActions([]),
      suggest: (issue) => new Promise((resolve) => answers.set(issue.text, resolve)),
    };
    const mounted = mount(null, 0, actions);
    const doc = mounted.view.state.doc;
    const first = locatedIssueFor(doc, mounted.sidOf(0), 'prose');
    const second = locatedIssueFor(doc, mounted.sidOf(0), 'here');
    act(() => {
      mounted.view.dispatch(
        mounted.view.state.tr.setMeta(proofingKey, {
          type: 'answers',
          liveSegmentIds: liveSegmentIds(doc),
          segmentIds: [first.issue.segmentId],
          issues: [first, second],
        }),
      );
    });
    const marks = Array.from(mounted.view.dom.querySelectorAll('.proof-mark'));
    expect(marks).toHaveLength(2);

    press(marks[0], 2);
    contextMenu(marks[0]);
    await act(async () => {
      answers.get('prose')?.([{ replacement: 'proses' }]);
      await Promise.resolve();
    });
    expect(labels()).toContain('proses');

    press(marks[1], 2);
    contextMenu(marks[1]);
    expect(labels()).not.toContain('proses');
    expect(rows()[0]).toEqual({ label: 'ProofingSuggestionsLoading', disabled: true });
    expect(rows().find((row) => row.label === 'ProofingAddToDictionary')?.disabled).toBe(true);

    await act(async () => {
      answers.get('here')?.([{ replacement: 'there' }]);
      await Promise.resolve();
    });
    expect(labels()).toContain('there');
  });

  it('offers the word on a right press when a range is selected elsewhere', async () => {
    const mounted = mount(null, 0, fakeActions(['proses']));
    const mark = mounted.markWord('prose');
    act(() => {
      mounted.view.dispatch(
        mounted.view.state.tr.setSelection(TextSelection.create(mounted.view.state.doc, 8, 10)),
      );
    });

    press(mark, 2);
    contextMenu(mark);
    await act(() => Promise.resolve());

    expect(labels()[0]).toBe('proses');
    expect(labels()).toContain('ProofingAddToDictionary');
  });

  it('writes a chosen suggestion through the actions', async () => {
    const actions = fakeActions(['proses']);
    const mounted = mount(null, 0, actions);
    const mark = mounted.markWord('prose');

    press(mark, 2);
    contextMenu(mark);
    await act(() => Promise.resolve());
    const row = Array.from(document.querySelectorAll('[role="menuitem"]')).find((item) =>
      item.textContent?.includes('proses'),
    );
    act(() => {
      row?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });

    expect(actions.apply).toHaveBeenCalledWith(expect.objectContaining({ text: 'prose' }), 'proses');
  });

  it('says so when the checker has no suggestion, and still offers the word actions', async () => {
    const mounted = mount(null, 0, fakeActions([]));
    const mark = mounted.markWord('prose');

    press(mark, 2);
    contextMenu(mark);
    await act(() => Promise.resolve());

    expect(rows()[0]).toEqual({ label: 'ProofingNoSuggestions', disabled: true });
    expect(labels()).toContain('ProofingAddToDictionary');
  });

  it('offers the same menu from the keyboard with the caret in a marked word', async () => {
    const mounted = mount(null, 0, fakeActions(['proses']));
    mounted.markWord('prose');
    act(() => {
      mounted.view.dispatch(mounted.view.state.tr.setSelection(TextSelection.create(mounted.view.state.doc, 3)));
    });

    contextMenu(mounted.surface);
    await act(() => Promise.resolve());

    expect(labels()[0]).toBe('proses');
    expect(labels()).toContain('ProofingIgnoreInNote');
  });

  it('opens the menu with suggestions on Alt+Enter in a marked word', async () => {
    const mounted = mount(null, 0, fakeActions(['proses']));
    mounted.markWord('prose');
    const uninstall = installMenuTrigger(mounted.view);
    const alt = () =>
      act(() => {
        mounted.view.dom.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', altKey: true, bubbles: true, cancelable: true }));
      });
    act(() => {
      mounted.view.dispatch(mounted.view.state.tr.setSelection(TextSelection.create(mounted.view.state.doc, 3)));
    });
    alt();
    await act(() => Promise.resolve());
    expect(labels()[0]).toBe('proses');
    uninstall();
  });

  it('focuses the first suggestion again when the menu is reopened on the same word', async () => {
    const mounted = mount(null, 0, fakeActions(['proses']));
    mounted.markWord('prose');
    const uninstall = installMenuTrigger(mounted.view);
    const alt = () =>
      act(() => {
        mounted.view.dom.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', altKey: true, bubbles: true, cancelable: true }));
      });
    act(() => {
      mounted.view.dispatch(mounted.view.state.tr.setSelection(TextSelection.create(mounted.view.state.doc, 3)));
    });
    alt();
    await act(() => Promise.resolve());
    expect(document.activeElement?.textContent).toContain('proses');

    act(() => {
      document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    });
    await act(() => Promise.resolve());
    mounted.view.focus();
    alt();
    await act(() => Promise.resolve());
    expect(document.activeElement?.textContent).toContain('proses');
    uninstall();
  });

  it('puts keyboard focus on Add to dictionary when there is no suggestion', async () => {
    const mounted = mount(null, 0, fakeActions([]));
    mounted.markWord('prose');
    act(() => {
      mounted.view.dispatch(mounted.view.state.tr.setSelection(TextSelection.create(mounted.view.state.doc, 3)));
    });

    contextMenu(mounted.surface);
    await act(() => Promise.resolve());

    expect(document.activeElement?.textContent).toContain('ProofingAddToDictionary');
  });

  it('keeps the plain menu on a marked word when nothing is checking the note', () => {
    allowPaste();
    const mounted = mount(null, 0);
    const mark = mounted.markWord('prose');

    press(mark, 2);
    contextMenu(mark);

    expect(labels()).toEqual(['Cut', 'Copy', 'Paste']);
  });

  it('opens over a marked word when a range is selected', () => {
    allowPaste();
    const mounted = mount(null, 0);
    const mark = mounted.markWord('prose');
    act(() => {
      mounted.view.dispatch(
        mounted.view.state.tr.setSelection(TextSelection.create(mounted.view.state.doc, 2, 5)),
      );
    });

    press(mark, 2);
    contextMenu(mark);
    expect(labels()).toEqual(['Cut', 'Copy', 'Paste']);
  });

  it('reads the live selection when the keyboard asks, not the last press', () => {
    const mounted = mount(null, null);
    recordImagePress({ pos: mounted.posOf(1), sid: mounted.sidOf(1) });
    expect(rightClick(mounted.surface)).toContain('ImageCropReposition');

    act(() => {
      setBlockSelection(mounted.view, { selected: new Set([mounted.sidOf(0)]), anchorSid: mounted.sidOf(0) });
    });
    contextMenu(mounted.surface);

    expect(labels().some((label) => label.startsWith('MoveUp'))).toBe(true);
    expect(labels()).not.toContain('ImageCropReposition');
  });

  it('takes the picture from the press when the coordinate resolves to nothing', () => {
    const mounted = mount(1, null);
    recordImagePress({ pos: mounted.posOf(1), sid: mounted.sidOf(1) });
    const text = rightClick(mounted.surface);
    expect(text).toContain('ImageCropReposition');
    expect(text).not.toContain('MoveUp');
  });

  it('ignores a press whose block is no longer the one it named', () => {
    const mounted = mount(1, 0);
    recordImagePress({ pos: mounted.posOf(1), sid: 'gone42' });
    const text = rightClick(mounted.surface);
    expect(text).toContain('MoveUp');
    expect(text).not.toContain('ImageCropReposition');
  });

  it('spends the press on one snapshot, so a second right-click reads the coordinate', () => {
    const mounted = mount(1, 0);
    recordImagePress({ pos: mounted.posOf(1), sid: mounted.sidOf(1) });
    expect(rightClick(mounted.surface)).toContain('ImageCropReposition');
    const text = rightClick(mounted.surface);
    expect(text).toContain('MoveUp');
    expect(text).not.toContain('ImageCropReposition');
  });

  it('drops a press that opened no menu, so it cannot decide a later one', () => {
    const mounted = mount(0, 0);
    recordImagePress({ pos: mounted.posOf(1), sid: mounted.sidOf(1) });
    press(mounted.surface, 0);
    const text = rightClick(mounted.surface);
    expect(text).toContain('MoveUp');
    expect(text).not.toContain('ImageCropReposition');
  });
});
