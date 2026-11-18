/**
 * The "Symbol" slash row, the one place the symbol picker is discoverable from
 * a menu. Nobody knows a backslash does anything, so the row opens the picker
 * itself and leaves typing `\` as the quick path for people who know it. The
 * row writes nothing: it asks the picker plugin to open once the menu's own
 * edit has landed, so the line is as the user left it until a symbol is chosen.
 */

import type { SlashContribution } from '../registry/types';
import { blockContext } from '../commands/caret-block';
import { OPEN_SYMBOL_PICKER } from '../slash';

export const symbolSlashRow: SlashContribution = {
  label: 'Symbol',
  description: 'SymbolDescription',
  icon: 'notes/symbol',
  keywords: ['greek', 'latex', 'character', 'math', 'arrow', 'unicode'],
  group: 'insert',
  insert: (state, dispatch) => {
    const ctx = blockContext(state);
    if (!ctx || ctx.line.type.spec.code === true) return;
    dispatch(state.tr.setMeta(OPEN_SYMBOL_PICKER, true));
  },
};
