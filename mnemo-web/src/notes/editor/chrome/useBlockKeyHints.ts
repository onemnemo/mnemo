import { useCallback } from 'react';

import { formatChord } from '@/keybinds/chord';
import { firstChord, useKeybindStore } from '@/keybinds/store';

import { BLOCK_KEY_DEFAULTS, type BlockKeyAction } from '../commands/block-keys';

const VERB_ACTIONS: Readonly<Record<string, BlockKeyAction>> = {
  'move-up': 'editor.block.moveUp',
  'move-down': 'editor.block.moveDown',
  duplicate: 'editor.block.duplicate',
};

/** Reads the live catalog so a rebind shows at once. */
export function useBlockKeyHints(): (verbId: string, marked: boolean) => string | undefined {
  const byAction = useKeybindStore((state) => state.byAction);
  return useCallback(
    (verbId: string, marked: boolean) => {
      // Delete removes only marked blocks. Its chord shows only when some are marked.
      if (verbId === 'delete') return marked ? formatChord('Delete') : undefined;
      const action = VERB_ACTIONS[verbId];
      if (!action) return undefined;
      const keybind = byAction[action];
      const chord = keybind ? firstChord(keybind) : BLOCK_KEY_DEFAULTS[action];
      return chord ? formatChord(chord) : undefined;
    },
    [byAction],
  );
}
