// @vitest-environment jsdom

// A version conflict offers to keep my text. Reloading asks for confirmation before it drops the text on screen.

import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useI18nStore } from '@/i18n/store';
import { SaveStateIndicator } from './SaveStateIndicator';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLElement;
let root: Root;
const onReload = vi.fn();
const onKeepMine = vi.fn();

function press(label: string): void {
  const button = [...container.querySelectorAll('button')].find((candidate) => candidate.textContent === label);
  if (!button) throw new Error(`no button ${label}`);
  act(() => button.click());
}

beforeEach(() => {
  onReload.mockReset();
  onKeepMine.mockReset();
  useI18nStore.setState({
    bundle: {
      Notes: {
        SaveStateConflict: 'Changed',
        SaveStateConflictDescription: 'd',
        SaveStateReload: 'Reload',
        SaveStateKeepMine: 'Keep mine',
        SaveStateReloadConfirm: 'Discard?',
        SaveStateReloadDiscard: 'Discard and reload',
        SaveStateReloadCancel: 'Keep editing',
      },
    },
  });
  container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  act(() =>
    root.render(
      <SaveStateIndicator
        state="version_conflict"
        autosave
        onReload={onReload}
        onKeepMine={onKeepMine}
        onSave={() => undefined}
      />,
    ),
  );
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  useI18nStore.setState({ bundle: {} });
});

describe('the conflict actions', () => {
  it('keeps my text with one press', () => {
    press('Keep mine');

    expect(onKeepMine).toHaveBeenCalledTimes(1);
    expect(onReload).not.toHaveBeenCalled();
  });

  it('asks before reloading, and reloads only on the second press', () => {
    press('Reload');
    expect(onReload).not.toHaveBeenCalled();

    press('Discard and reload');

    expect(onReload).toHaveBeenCalledTimes(1);
  });

  it('goes back to editing without reloading', () => {
    press('Reload');
    press('Keep editing');

    expect(onReload).not.toHaveBeenCalled();
    expect(container.textContent).toContain('Reload');
  });
});
