import { useEffect, useRef } from 'react';

import { matchesEvent, parseChord } from '@/keybinds/chord';
import { registerKeybindAction } from '@/keybinds/registry';

export const SAVE_ACTION_ID = 'editor.save';

/** Matched directly because the keybind catalog can be late or miss the action. */
const SAVE_CHORD = parseChord('Primary+S');

const saves = new Set<() => void>();

/** A page and the side peek can both have an editor open, and the shortcut saves both. */
const saveAll = () => saves.forEach((save) => save());

/** The save is read through a ref so a fresh closure each render does not reinstall the listener. */
export function useSaveShortcut(save: () => void): void {
  const latest = useRef(save);
  latest.current = save;

  useEffect(() => {
    const run = () => {
      latest.current();
    };

    saves.add(run);
    const unregister = registerKeybindAction(SAVE_ACTION_ID, saveAll);

    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.defaultPrevented || event.repeat) return;
      if (!matchesEvent(SAVE_CHORD, event)) return;
      event.preventDefault();
      saveAll();
    };

    window.addEventListener('keydown', onKeyDown);
    return () => {
      saves.delete(run);
      if (saves.size === 0) unregister();
      window.removeEventListener('keydown', onKeyDown);
    };
  }, []);
}
