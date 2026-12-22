// @vitest-environment jsdom

/** The title line over a database, rendered under StrictMode. */

import { act, StrictMode, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useI18nStore } from '@/i18n/store';

import { DatabaseHeader } from './DatabaseBlock';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const EN = { DatabaseUntitled: 'Untitled database', DatabaseTitleField: 'Database title' };

const roots: Root[] = [];

beforeEach(() => {
  useI18nStore.setState({ language: 'en', bundle: { NotesEditor: EN } });
});

afterEach(() => {
  while (roots.length > 0) {
    const root = roots.pop()!;
    act(() => root.unmount());
  }
  document.body.replaceChildren();
  useI18nStore.setState({ bundle: {} });
});

async function settle(): Promise<void> {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

async function render(node: ReactNode): Promise<HTMLElement> {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const root = createRoot(host);
  roots.push(root);
  await act(async () => root.render(<StrictMode>{node}</StrictMode>));
  await settle();
  return host;
}

describe('the database title field', () => {
  it('leaves an Enter that ends a conversion to the input method, and renames on the next Enter', async () => {
    const onRename = vi.fn();
    const host = await render(<DatabaseHeader title="Reading list" onRename={onRename} />);
    const field = host.querySelector<HTMLInputElement>('input')!;
    await act(async () => field.focus());
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
    await act(async () => {
      set.call(field, '読書');
      field.dispatchEvent(new Event('input', { bubbles: true }));
    });
    const enter = (init: KeyboardEventInit) => act(async () => void field.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true, ...init })));
    await enter({ keyCode: 229 });
    expect(document.activeElement).toBe(field);
    expect(onRename).not.toHaveBeenCalled();
    await enter({});
    expect(onRename).toHaveBeenCalledWith('読書');
  });
});

describe('the title of a database that cannot be renamed', () => {
  it('puts a translated placeholder over an inline database nobody named', async () => {
    expect((await render(<DatabaseHeader title="" />)).textContent).toBe('Untitled database');
  });

  it('draws nothing for a page database without tabs', async () => {
    expect((await render(<DatabaseHeader title={null} />)).childElementCount).toBe(0);
  });
});
