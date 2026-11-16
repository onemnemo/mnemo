// @vitest-environment jsdom

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useSettingsStore } from '@/settings/store';

import { NoteTags } from './NoteTags';
import { setTagColour } from './tag-colours';

const mocks = vi.hoisted(() => ({ notes: [] as unknown[] }));

vi.mock('@/settings/api', () => ({
  fetchSettingValues: vi.fn(),
  putSettingValue: vi.fn(async () => undefined),
}));
vi.mock('@/nav/api', () => ({ fetchNav: vi.fn(async () => []) }));
vi.mock('@/app/router', () => ({ navigate: vi.fn() }));
vi.mock('@/i18n/useT', () => ({
  useT: () => (_ns: string, key: string, params?: Record<string, string>) =>
    params ? `${key}:${Object.values(params).join(',')}` : key,
}));
vi.mock('@/notes/api', () => ({
  useNotesQuery: () => ({ data: mocks.notes }),
}));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLDivElement;
let root: Root;

function show(tags: string[]) {
  const onAdd = vi.fn();
  const onRemove = vi.fn();
  const onRename = vi.fn();
  act(() => root.render(<NoteTags tags={tags} onAdd={onAdd} onRemove={onRemove} onRename={onRename} />));
  return { onAdd, onRemove, onRename };
}

const pill = (name: string) => host.querySelector<HTMLElement>(`button[aria-label="TagMenuFormat:${name}"]`)!;
const menu = () => document.body.querySelector<HTMLElement>('[role="menu"]');
const items = () => Array.from(document.body.querySelectorAll<HTMLElement>('[role="menuitem"]'));
const key = (el: Element, name: string) =>
  act(() => void el.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true })));
const flush = () => act(async () => {});
const tick = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 10)));

function startRename(from: string) {
  act(() => pill(from).dispatchEvent(new MouseEvent('dblclick', { bubbles: true })));
  return host.querySelector<HTMLInputElement>('input[aria-label="TagRename"]')!;
}

function type(input: HTMLInputElement, value: string) {
  const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
  act(() => {
    set.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

beforeEach(() => {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  mocks.notes = [];
  useSettingsStore.setState({ values: {} });
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  useSettingsStore.setState({ values: {} });
});

describe('NoteTags', () => {
  it('draws a pill with its hue and a menu behind it', async () => {
    show(['math']);
    expect(pill('math').textContent).toBe('math');
    expect(pill('math').style.getPropertyValue('--tag-hue')).not.toBe('');
    key(pill('math'), 'Enter');
    await flush();
    expect(menu()?.textContent).toContain('TagColour');
  });

  it('moves focus into the menu when it opens from the keyboard and walks it with the arrows', async () => {
    show(['math']);
    pill('math').focus();
    key(pill('math'), 'Enter');
    await flush();
    expect(menu()?.contains(document.activeElement)).toBe(true);
    key(menu()!, 'ArrowDown');
    await tick();
    expect(document.activeElement?.getAttribute('role')).toMatch(/^menuitem/);
    const first = document.activeElement;
    key(document.activeElement!, 'ArrowDown');
    await tick();
    expect(document.activeElement).not.toBe(first);
    expect(menu()?.contains(document.activeElement)).toBe(true);
  });

  it('offers the colours as checkable items in a submenu', async () => {
    show(['math']);
    setTagColour('math', 255);
    key(pill('math'), 'Enter');
    await flush();
    const colour = items().find((el) => el.textContent?.includes('TagColour'))!;
    key(colour, 'ArrowRight');
    await flush();
    const blue = Array.from(document.body.querySelectorAll<HTMLElement>('[role="menuitemcheckbox"]')).find((el) =>
      el.textContent?.includes('TagColourBlue'),
    )!;
    expect(blue.getAttribute('aria-checked')).toBe('true');
  });

  it('removes a tag from the page from the menu and focuses the next pill', async () => {
    const { onRemove } = show(['math', 'bio']);
    key(pill('math'), 'Enter');
    await flush();
    act(() => items().find((el) => el.textContent?.includes('TagRemove'))!.click());
    expect(onRemove).toHaveBeenCalledWith('math');
    expect(document.activeElement).toBe(pill('bio'));
  });

  it('removes a focused pill with Delete and lands on the add button after the last one', () => {
    const { onRemove } = show(['math']);
    key(pill('math'), 'Delete');
    expect(onRemove).toHaveBeenCalledWith('math');
    expect(document.activeElement).toBe(host.querySelector('[data-tag-stop=""]'));
  });

  it('shows a tag that shares a name with an object property', () => {
    show(['constructor', '__proto__']);
    expect(pill('constructor').style.getPropertyValue('--tag-hue')).toMatch(/^\d+$/);
    expect(pill('__proto__').style.getPropertyValue('--tag-hue')).toMatch(/^\d+$/);
  });
});

describe('focus after the menu closes', () => {
  it('returns to the pill after Escape', async () => {
    show(['math']);
    pill('math').focus();
    key(pill('math'), 'Enter');
    await flush();
    key(menu()!, 'Escape');
    await tick();
    expect(menu()).toBeNull();
    expect(document.activeElement).toBe(pill('math'));
  });

  it('returns to the pill after picking a colour', async () => {
    show(['math']);
    pill('math').focus();
    key(pill('math'), 'Enter');
    await flush();
    key(items().find((el) => el.textContent?.includes('TagColour'))!, 'ArrowRight');
    await flush();
    act(() => document.body.querySelector<HTMLElement>('[role="menuitemcheckbox"]')!.click());
    await tick();
    expect(menu()).toBeNull();
    expect(document.activeElement).toBe(pill('math'));
  });

  it('leaves focus to the rename field when Rename is picked', async () => {
    show(['math']);
    pill('math').focus();
    key(pill('math'), 'Enter');
    await flush();
    act(() => items().find((el) => el.textContent?.includes('TagRename'))!.click());
    await tick();
    expect(document.activeElement).toBe(host.querySelector('input[aria-label="TagRename"]'));
  });
});

describe('renaming', () => {
  it('replaces the tag on this page only', () => {
    const { onRename } = show(['math', 'a']);
    const input = startRename('math');
    type(input, 'maths');
    act(() => input.blur());
    expect(onRename).toHaveBeenCalledTimes(1);
    expect(onRename).toHaveBeenCalledWith('math', 'maths');
  });

  it('allows a change of case alone', () => {
    const { onRename } = show(['Bio']);
    const input = startRename('Bio');
    type(input, 'bio');
    act(() => input.blur());
    expect(onRename).toHaveBeenCalledWith('Bio', 'bio');
  });

  it('ignores an unchanged or empty name', () => {
    const { onRename } = show(['math']);
    const input = startRename('math');
    act(() => input.blur());
    const again = startRename('math');
    type(again, '  ');
    act(() => again.blur());
    expect(onRename).not.toHaveBeenCalled();
  });

  it('cancels on Escape even when the field blurs as it goes', async () => {
    const { onRename } = show(['math']);
    const input = startRename('math');
    type(input, 'maths');
    key(input, 'Escape');
    act(() => input.dispatchEvent(new FocusEvent('focusout', { bubbles: true })));
    await flush();
    expect(onRename).not.toHaveBeenCalled();
    expect(host.querySelector('input[aria-label="TagRename"]')).toBeNull();
  });
});

describe('the picker', () => {
  it('does not offer to create a tag the page already has', async () => {
    const { onAdd } = show(['math']);
    act(() => host.querySelector<HTMLElement>('[data-tag-stop=""]')!.click());
    await flush();
    const input = document.body.querySelector<HTMLInputElement>('input[aria-label="AddTag"]')!;
    expect(input).not.toBeNull();
    type(input, 'Math');
    expect(document.body.textContent).not.toContain('TagCreateFormat');
    expect(document.body.textContent).toContain('TagAlreadyAddedFormat:Math');
    key(input, 'Enter');
    expect(onAdd).not.toHaveBeenCalled();
  });
});
