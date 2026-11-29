// Ids mirror the desktop action ids where one exists.

import type { Command, EditorState } from 'prosemirror-state';
import type { IconName } from '@/components/icon/icon-registry';
import {
  activeSwatchToken,
  clearSwatch,
  isFormatActive,
  toggleFormat,
} from '../marks/commands';
import { insertEquation } from '../atoms/commands';
import { clearFormatting } from './clear-formatting';
import { isChecklistItemChecked, toggleChecklistItem } from './checklist';
import { redo, undo } from '../history';

export type CommandGroup =
  | 'history'
  | 'inline-format'
  | 'block'
  | 'script'
  | 'color'
  | 'insert'
  | 'escape';

interface CommandMeta {
  readonly id: string;
  readonly titleKey: string;
  readonly icon?: IconName;
  readonly group: CommandGroup;
  readonly shortcut?: string;
  readonly aliases?: readonly string[];
  // Matched live against the keybind store so a rebind needs no rebuild.
  readonly defaultChord?: string;
}

export interface DirectCommand extends CommandMeta {
  readonly kind: 'direct';
  readonly run: Command;
  readonly isActive?: (state: EditorState) => boolean;
}

export interface SwatchCommand extends CommandMeta {
  readonly kind: 'swatch';
  readonly family: 'backgroundColor' | 'foregroundColor';
  readonly runWith: (token: string) => Command;
  readonly clear: Command;
  readonly activeToken: (state: EditorState) => string | null;
}

export type EditorCommand = DirectCommand | SwatchCommand;

function flag(
  id: string,
  kind: Parameters<typeof toggleFormat>[0],
  icon: IconName | undefined,
  group: CommandGroup,
  shortcut?: string,
): DirectCommand {
  return {
    kind: 'direct',
    id,
    titleKey: `notes.command.${id.replace(/^editor\./, '')}`,
    icon,
    group,
    shortcut,
    run: toggleFormat(kind),
    isActive: (state) => isFormatActive(state, kind),
  };
}

function swatch(
  id: string,
  family: SwatchCommand['family'],
  icon: IconName | undefined,
): SwatchCommand {
  const kind = family;
  return {
    kind: 'swatch',
    id,
    titleKey: `notes.command.${id.replace(/^editor\./, '')}`,
    icon,
    group: 'color',
    family,
    runWith: (token) => toggleFormat(kind, token),
    clear: clearSwatch(kind),
    activeToken: (state) => activeSwatchToken(state, kind),
  };
}

// Shortcuts match the desktop chords where the desktop has one.
export const EDITOR_COMMANDS: readonly EditorCommand[] = [
  {
    kind: 'direct',
    id: 'editor.undo',
    titleKey: 'notes.command.undo',
    group: 'history',
    shortcut: 'Mod-z',
    run: undo,
    // isCommandEnabled dry-runs undo so the button disables on an empty history.
  },
  {
    kind: 'direct',
    id: 'editor.redo',
    titleKey: 'notes.command.redo',
    group: 'history',
    shortcut: 'Mod-y',
    aliases: ['Mod-Shift-z'],
    run: redo,
  },
  flag('editor.bold', 'bold', 'formatting-toolbar/bold', 'inline-format', 'Mod-b'),
  flag('editor.italic', 'italic', 'formatting-toolbar/italic', 'inline-format', 'Mod-i'),
  flag('editor.underline', 'underline', 'formatting-toolbar/underline', 'inline-format', 'Mod-u'),
  flag(
    'editor.strikethrough',
    'strikethrough',
    'formatting-toolbar/strikethrough',
    'inline-format',
    'Mod-Shift-s',
  ),
  flag('editor.highlight', 'highlight', 'formatting-toolbar/highlighter', 'inline-format', 'Mod-Shift-h'),
  flag('editor.code', 'code', 'notes/code', 'inline-format', 'Mod-e'),
  swatch('editor.color.background', 'backgroundColor', undefined),
  swatch('editor.color.foreground', 'foregroundColor', undefined),
  flag('editor.subscript', 'subscript', 'formatting-toolbar/subscript', 'script', 'Mod-,'),
  flag('editor.superscript', 'superscript', 'formatting-toolbar/superscript', 'script', 'Mod-.'),
  {
    kind: 'direct',
    id: 'editor.equation',
    titleKey: 'notes.command.equation',
    group: 'insert',
    shortcut: 'Mod-Shift-e',
    run: insertEquation(),
  },
  {
    kind: 'direct',
    id: 'editor.checklist.toggle',
    titleKey: 'notes.command.checklist.toggle',
    icon: 'notes/todo',
    group: 'block',
    // Bound in the structural keymap. That keymap falls back to a soft break outside a to-do.
    shortcut: 'Mod-Enter',
    run: toggleChecklistItem,
    isActive: isChecklistItemChecked,
  },
  {
    kind: 'direct',
    id: 'editor.clearMarks',
    titleKey: 'notes.command.clearMarks',
    icon: 'formatting-toolbar/clear-formatting',
    group: 'escape',
    defaultChord: 'Primary+OemPipe',
    run: clearFormatting,
  },
];

export const COMMANDS_BY_ID: ReadonlyMap<string, EditorCommand> = new Map(
  EDITOR_COMMANDS.map((command) => [command.id, command]),
);

// A swatch takes a probe token since its availability depends only on the caret.
export function isCommandEnabled(command: EditorCommand, state: EditorState): boolean {
  if (command.kind === 'direct') return command.run(state);
  return command.runWith('__probe__')(state);
}
