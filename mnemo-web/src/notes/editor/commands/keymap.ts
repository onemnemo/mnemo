// Swatches take a token chosen at click time so they have no fixed chord.

import { keymap } from 'prosemirror-keymap';
import type { Command, Plugin } from 'prosemirror-state';
import { EDITOR_COMMANDS, type EditorCommand } from './catalog';

export type KeyBindings = Record<string, Command>;

export function editorKeyBindings(
  commands: readonly EditorCommand[] = EDITOR_COMMANDS,
): KeyBindings {
  const bindings: KeyBindings = {};
  for (const command of commands) {
    if (command.kind !== 'direct' || !command.shortcut) continue;
    for (const chord of [command.shortcut, ...(command.aliases ?? [])]) {
      // Two commands on one chord is a catalog bug so this throws.
      if (Object.prototype.hasOwnProperty.call(bindings, chord)) {
        throw new Error(`Duplicate editor shortcut "${chord}" (${command.id}).`);
      }
      bindings[chord] = command.run;
    }
  }
  return bindings;
}

export function editorKeymap(commands?: readonly EditorCommand[]): Plugin {
  return keymap(editorKeyBindings(commands));
}
