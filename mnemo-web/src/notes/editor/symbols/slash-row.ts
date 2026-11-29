import type { SlashContribution } from '../registry/types';
import { canTypeAt } from '../commands/caret-block';
import { OPEN_SYMBOL_PICKER } from '../slash';

export const symbolSlashRow: SlashContribution = {
  label: 'Symbol',
  description: 'SymbolDescription',
  icon: 'notes/symbol',
  keywords: ['greek', 'latex', 'character', 'math', 'arrow', 'unicode'],
  group: 'insert',
  insert: (state, dispatch) => {
    if (!canTypeAt(state)) return;
    dispatch(state.tr.setMeta(OPEN_SYMBOL_PICKER, true));
  },
};
