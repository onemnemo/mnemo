// @vitest-environment jsdom

import { act, StrictMode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useSettingsStore } from '@/settings/store';
import { usePaletteStore } from '@/stores/palette';

import { NoteTags } from './NoteTags';
import { fitTags } from './tag-layout';
import { pickerOptions } from './tag-model';
import { getTagColours, nextTagHue, pickedHue, setTagColour } from './tag-colours';

const mocks = vi.hoisted(() => ({
  notes: [] as unknown[] | undefined,
  notesState: {} as { isPending?: boolean; isError?: boolean },
  rename: vi.fn(async () => false),
  remove: vi.fn(async () => [{ noteId: 'n1', index: 0, tag: 'math' }]),
  restore: vi.fn(async () => undefined),
  toast: vi.fn(),
}));

vi.mock('@/settings/api', () => ({
  fetchSettingValues: vi.fn(),
  putSettingValue: vi.fn(async () => undefined),
}));
vi.mock('@/nav/api', () => ({ fetchNav: vi.fn(async () => []) }));
vi.mock('@/i18n/useT', () => ({
  useT: () => (_ns: string, key: string, params?: Record<string, string>) =>
    params ? `${key}:${Object.values(params).join(',')}` : key,
}));
vi.mock('@/notes/api', () => ({
  useNotesQuery: () => ({ data: mocks.notes, ...mocks.notesState }),
}));
vi.mock('@/stores/toast', () => ({ toast: { action: mocks.toast } }));
vi.mock('./tag-actions', () => ({
  useTagEverywhere: () => ({
    pagesWith: (tag: string) =>
      (mocks.notes as { tags?: string[] }[]).filter((note) => note.tags?.some((each) => each.toLowerCase() === tag.toLowerCase())),
    rename: mocks.rename,
    remove: mocks.remove,
    restore: mocks.restore,
  }),
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;

function show(tags: string[]) {
  const onAdd = vi.fn();
  const onRemove = vi.fn();
  act(() =>
    root.render(
      <StrictMode>
        <NoteTags tags={tags} onAdd={onAdd} onRemove={onRemove} />
      </StrictMode>,
    ),
  );
  return { onAdd, onRemove };
}

const pill = (name: string) => host.querySelector<HTMLElement>(`button[data-tag-stop="${name}"]`)!;
const plus = () => host.querySelector<HTMLElement>('[data-tag-stop=""]')!;
const key = (el: Element, name: string) =>
  act(() => void el.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true })));
const flush = () => act(async () => {});
const button = (text: string) =>
  Array.from(document.body.querySelectorAll<HTMLElement>('button')).find((el) => el.textContent?.startsWith(text))!;
const options = () => Array.from(document.body.querySelectorAll<HTMLElement>('[role="option"]'));

function type(input: HTMLInputElement, value: string) {
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
  act(() => {
    set.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

async function openEditor(name: string) {
  act(() => void pill(name).dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true })));
  await flush();
  return document.body.querySelector<HTMLInputElement>('input[aria-label="TagName"]')!;
}

async function openPicker() {
  act(() => plus().click());
  await flush();
  return document.body.querySelector<HTMLInputElement>('input[aria-label="TagPickerPlaceholder"]')!;
}

beforeEach(() => {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  mocks.notes = [];
  mocks.notesState = {};
  vi.clearAllMocks();
  useSettingsStore.setState({ values: {} });
  usePaletteStore.setState({ open: false, tag: null });
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  useSettingsStore.setState({ values: {} });
});

describe('the tag row', () => {
  it('names a pill by what a click on it does', () => {
    show(['math']);
    expect(host.querySelector('button[aria-label="TagFindPagesFormat:math"]')).not.toBeNull();
  });

  it('draws a pill with its hue and opens search filtered by the tag on a click', () => {
    show(['math']);
    expect(pill('math').textContent).toBe('math');
    expect(pill('math').style.getPropertyValue('--tag-hue')).not.toBe('');
    act(() => pill('math').click());
    expect(usePaletteStore.getState()).toMatchObject({ open: true, tag: 'math' });
  });

  it('removes a focused pill with Delete and lands on the add button after the last one', () => {
    const { onRemove } = show(['math']);
    key(pill('math'), 'Delete');
    expect(onRemove).toHaveBeenCalledWith('math');
    expect(document.activeElement).toBe(plus());
  });

  it('labels the add button with its text when the page has no tags', () => {
    show([]);
    expect(plus().textContent).toBe('AddTag');
    show(['math']);
    expect(plus().textContent).toBe('');
  });

  it('shows a tag that shares a name with an object property', () => {
    show(['constructor', '__proto__']);
    expect(pill('constructor').style.getPropertyValue('--tag-hue')).toMatch(/^\d+$/);
    expect(pill('__proto__').style.getPropertyValue('--tag-hue')).toMatch(/^\d+$/);
  });
});

describe('fitting tags on one row', () => {
  it('keeps every tag when they fit beside the add button', () => {
    expect(fitTags([50, 50], 200, 28)).toBe(2);
  });

  it('keeps as many as fit beside the +N chip and the add button', () => {
    // 20 for the add button. 28 + 4 for the chip. 54 per tag.
    expect(fitTags([50, 50, 50, 50], 170, 28)).toBe(2);
  });

  it('always keeps one tag', () => {
    expect(fitTags([400], 100, 28)).toBe(1);
  });
});

describe('the tag editor', () => {
  it('opens on a right-click with the name and the colours', async () => {
    setTagColour('math', 255);
    show(['math']);
    const input = await openEditor('math');
    expect(input.value).toBe('math');
    const blue = document.body.querySelector('[role="radio"][aria-label="TagColourBlue"]');
    expect(blue?.getAttribute('aria-checked')).toBe('true');
  });

  it('sets a colour and clears it when the same one is picked again', async () => {
    show(['math']);
    await openEditor('math');
    const red = () => document.body.querySelector<HTMLElement>('[role="radio"][aria-label="TagColourRed"]')!;
    act(() => red().click());
    expect(pickedHue('math', getTagColours())).toBe(25);
    act(() => red().click());
    expect(pickedHue('math', getTagColours())).toBeUndefined();
  });

  it('renames the tag everywhere on Enter', async () => {
    show(['math']);
    const input = await openEditor('math');
    type(input, 'maths');
    key(input, 'Enter');
    expect(mocks.rename).toHaveBeenCalledWith('math', 'maths');
  });

  it('leaves an Enter that ends a conversion to the input method', async () => {
    mocks.notes = [{ tags: ['math'] }];
    show(['math']);
    const name = await openEditor('math');
    type(name, '数学');
    act(() => void name.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', keyCode: 229, bubbles: true, cancelable: true })));
    await flush();
    expect(mocks.rename).not.toHaveBeenCalled();
    expect(document.body.querySelector('input[aria-label="TagName"]')).not.toBeNull();
  });

  it('saves a typed name when the editor is left another way', async () => {
    show(['math', 'bio']);
    const input = await openEditor('math');
    type(input, 'maths');
    await openEditor('bio');
    expect(mocks.rename).toHaveBeenCalledWith('math', 'maths');
  });

  it('puts focus back on the pill after Escape', async () => {
    show(['math']);
    pill('math').focus();
    const input = await openEditor('math');
    key(input, 'Escape');
    // The popover hands focus back in a timer after it closes.
    await act(() => vi.waitFor(() => expect(document.activeElement).toBe(pill('math'))));
    expect(document.body.querySelector('input[aria-label="TagName"]')).toBeNull();
  });

  it('keeps the name on Escape and ignores an unchanged or empty name', async () => {
    show(['math']);
    let input = await openEditor('math');
    type(input, 'maths');
    key(input, 'Escape');
    input = await openEditor('math');
    key(input, 'Enter');
    input = await openEditor('math');
    type(input, '  ');
    key(input, 'Enter');
    expect(mocks.rename).not.toHaveBeenCalled();
  });

  it('removes the tag from this page and focuses the next pill', async () => {
    const { onRemove } = show(['math', 'bio']);
    await openEditor('math');
    act(() => button('TagRemove').click());
    expect(onRemove).toHaveBeenCalledWith('math');
    expect(document.activeElement).toBe(pill('bio'));
  });

  it('deletes the tag everywhere and offers an undo', async () => {
    mocks.notes = [{ id: 'n1', tags: ['math'] }];
    show(['math']);
    await openEditor('math');
    await act(async () => button('TagDeleteEverywhere').click());
    expect(mocks.remove).toHaveBeenCalledWith('math');
    expect(mocks.toast).toHaveBeenCalledTimes(1);
  });

  it('opens search filtered by the tag from View pages', async () => {
    mocks.notes = [{ id: 'n1', tags: ['math'] }];
    show(['math']);
    await openEditor('math');
    act(() => button('TagViewPages').click());
    await flush();
    expect(usePaletteStore.getState()).toMatchObject({ open: true, tag: 'math' });
  });
});

describe('the picker', () => {
  it('checks the page tags and adds or removes on a click while staying open', async () => {
    mocks.notes = [{ tags: ['math'] }, { tags: ['bio'] }];
    const { onAdd, onRemove } = show(['math']);
    await openPicker();
    const [first, second] = options();
    expect(first.textContent).toContain('math');
    expect(first.getAttribute('aria-selected')).toBe('true');
    expect(second.getAttribute('aria-selected')).toBe('false');
    act(() => second.click());
    expect(onAdd).toHaveBeenCalledWith('bio');
    act(() => first.click());
    expect(onRemove).toHaveBeenCalledWith('math');
    expect(document.body.querySelector('input[aria-label="TagPickerPlaceholder"]')).not.toBeNull();
  });

  it('creates a new tag in the next colour', async () => {
    mocks.notes = [{ tags: ['math'] }];
    const { onAdd } = show([]);
    const input = await openPicker();
    type(input, 'chem');
    expect(options().at(-1)?.textContent).toContain('TagCreate');
    key(input, 'Enter');
    expect(onAdd).toHaveBeenCalledWith('chem');
    expect(pickedHue('chem', getTagColours())).toBe(nextTagHue(1));
  });

  it('keeps the editor on an Escape that ends a conversion', async () => {
    mocks.notes = [{ tags: ['math'] }];
    show([]);
    await openPicker();
    act(() => document.body.querySelector<HTMLElement>('[data-tag-edit="math"]')!.click());
    const name = document.body.querySelector<HTMLInputElement>('input[aria-label="TagName"]')!;
    act(() => void name.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', keyCode: 229, bubbles: true, cancelable: true })));
    await flush();
    expect(document.body.querySelector('input[aria-label="TagName"]')).not.toBeNull();
  });

  it.each([
    ['loading', { isPending: true }, 'TagPickerLoading'],
    ['could not be read', { isError: true }, 'TagPickerFailed'],
    ['has no tags', {}, 'TagPickerEmpty'],
  ])('says so when the list of pages %s', async (_case, state, message) => {
    mocks.notes = undefined;
    mocks.notesState = state;
    show([]);
    await openPicker();
    const list = document.body.querySelector('[role="listbox"]')!;
    expect(list.textContent).toBe(message);
  });

  it('lists a renamed tag once and a deleted tag not at all', async () => {
    mocks.notes = [{ id: 'n1', tags: ['math', 'art'] }];
    show(['math', 'art']);
    await openPicker();
    const names = () => options().map((el) => el.querySelector('.truncate')?.textContent);
    const edit = async (tag: string) => {
      act(() => document.body.querySelector<HTMLElement>(`[data-tag-edit="${tag}"]`)!.click());
      await flush();
    };

    await edit('math');
    mocks.rename.mockResolvedValueOnce(true);
    const input = document.body.querySelector<HTMLInputElement>('input[aria-label="TagName"]')!;
    type(input, 'maths');
    mocks.notes = [{ id: 'n1', tags: ['maths', 'art'] }];
    key(input, 'Enter');
    await flush();
    show(['maths', 'art']);
    expect(names()).toEqual(['maths', 'art']);

    await edit('art');
    mocks.notes = [{ id: 'n1', tags: ['maths'] }];
    act(() => button('TagDeleteEverywhere').click());
    await flush();
    show(['maths']);
    expect(names()).toEqual(['maths']);
  });

  it('clears the typed text after a tag is added', async () => {
    mocks.notes = [{ tags: ['math'] }, { tags: ['bio'] }];
    const { onAdd } = show([]);
    const input = await openPicker();
    type(input, 'chem');
    key(input, 'Enter');
    expect(onAdd).toHaveBeenCalledWith('chem');
    expect(input.value).toBe('');
    type(input, 'bi');
    key(input, 'Enter');
    expect(onAdd).toHaveBeenLastCalledWith('bio');
    expect(input.value).toBe('');
    expect(options()).toHaveLength(2);
  });

  it('leaves an Enter that ends a conversion to the input method', async () => {
    mocks.notes = [{ tags: ['math'] }];
    const { onAdd } = show([]);
    const input = await openPicker();
    type(input, 'chem');
    act(() => void input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', keyCode: 229, bubbles: true, cancelable: true })));
    expect(onAdd).not.toHaveBeenCalled();
  });

  it('does not offer to create a tag that already exists', async () => {
    mocks.notes = [{ tags: ['math'] }];
    const { onAdd } = show(['math']);
    const input = await openPicker();
    type(input, 'Math');
    expect(document.body.textContent).not.toContain('TagCreate');
    key(input, 'Enter');
    expect(onAdd).not.toHaveBeenCalled();
  });

  it('opens the editor from the pencil and goes back to the list on Escape', async () => {
    mocks.notes = [{ tags: ['math'] }];
    show([]);
    await openPicker();
    act(() => document.body.querySelector<HTMLElement>('[data-tag-edit="math"]')!.click());
    const name = document.body.querySelector<HTMLInputElement>('input[aria-label="TagName"]')!;
    expect(name.value).toBe('math');
    key(name, 'Escape');
    await flush();
    expect(document.body.querySelector('input[aria-label="TagName"]')).toBeNull();
    expect(document.body.querySelector('input[aria-label="TagPickerPlaceholder"]')).not.toBeNull();
  });

  it('opens the editor for the active tag with Shift+Enter and names the active row', async () => {
    mocks.notes = [{ tags: ['math'] }, { tags: ['bio'] }];
    show([]);
    const input = await openPicker();
    act(() => void input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true })));
    expect(input.getAttribute('aria-activedescendant')).toBe(options()[1].id);
    act(() => void input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', shiftKey: true, bubbles: true, cancelable: true })));
    expect(document.body.querySelector<HTMLInputElement>('input[aria-label="TagName"]')?.value).toBe('math');
  });
});

describe('picker order', () => {
  const all = [
    { tag: 'spanish', count: 7 },
    { tag: 'linear algebra', count: 5 },
    { tag: 'biochemistry', count: 3 },
    { tag: 'maths', count: 12 },
    { tag: 'chemistry', count: 8 },
  ];

  it('puts the page tags first in page order, then the rest by name', () => {
    expect(pickerOptions(all, ['maths', 'linear algebra'], '').map((entry) => entry.tag)).toEqual([
      'maths',
      'linear algebra',
      'biochemistry',
      'chemistry',
      'spanish',
    ]);
  });

  it('puts names that start with the text before ones that only contain it', () => {
    expect(pickerOptions(all, [], 'chem').map((entry) => entry.tag)).toEqual(['chemistry', 'biochemistry']);
  });
});
