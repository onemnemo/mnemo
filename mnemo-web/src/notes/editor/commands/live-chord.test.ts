// @vitest-environment jsdom

import { afterEach, describe, expect, it } from 'vitest';

import { useKeybindStore } from '@/keybinds/store';

import { liveChordAction, liveChordMatches } from './live-chord';

const DEFAULTS = { 'editor.a': 'Primary+Shift+A', 'editor.b': 'Primary+Shift+B' } as const;

function press(key: string): KeyboardEvent {
  return new KeyboardEvent('keydown', { key, ctrlKey: true, shiftKey: true });
}

function row(actionId: string, chord: string) {
  return {
    actionId,
    namespace: 'editor',
    scope: 'Local',
    enabled: true,
    bindings: [{ kind: 'Chord', chord }],
  };
}

afterEach(() => useKeybindStore.getState().setKeybinds([]));

describe('liveChordAction', () => {
  it('answers to the default chord while the catalog has no row', () => {
    expect(liveChordAction(press('A'), DEFAULTS)).toBe('editor.a');
    expect(liveChordAction(press('B'), DEFAULTS)).toBe('editor.b');
    expect(liveChordAction(press('C'), DEFAULTS)).toBeNull();
  });

  it('follows a rebind and drops the default of a row it has', () => {
    useKeybindStore.getState().setKeybinds([row('editor.a', 'Primary+Shift+K')] as never);
    expect(liveChordAction(press('K'), DEFAULTS)).toBe('editor.a');
    expect(liveChordAction(press('A'), DEFAULTS)).toBeNull();
    expect(liveChordAction(press('B'), DEFAULTS)).toBe('editor.b');
  });

  it('ignores a row for an action outside the set', () => {
    useKeybindStore.getState().setKeybinds([row('editor.other', 'Primary+Shift+K')] as never);
    expect(liveChordAction(press('K'), DEFAULTS)).toBeNull();
  });
});

describe('liveChordMatches', () => {
  it('matches one action against its default and its live row', () => {
    expect(liveChordMatches(press('A'), 'editor.a', 'Primary+Shift+A')).toBe(true);
    useKeybindStore.getState().setKeybinds([row('editor.a', 'Primary+Shift+K')] as never);
    expect(liveChordMatches(press('A'), 'editor.a', 'Primary+Shift+A')).toBe(false);
    expect(liveChordMatches(press('K'), 'editor.a', 'Primary+Shift+A')).toBe(true);
  });
});
