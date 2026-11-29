import { PluginKey } from 'prosemirror-state';
import { asOwnUndoStep } from '../history';
import { caretMenuPlugin, type CaretTrigger, type MenuRow, type TokenReader } from '../slash';
import { SYMBOL_GROUP_LABEL_KEY, type SymbolEntry } from './catalog';
import { readRecentSymbols, rememberSymbol } from './recent';
import { searchSymbols } from './search';
import { editorText } from '../editor-text';

export const symbolPaletteKey = new PluginKey<CaretTrigger | null>('mnemo-symbol-palette');

const BACKSLASH_READER: TokenReader = { trigger: '\\', spaces: false };

export interface SymbolPaletteOptions {
  readonly translate?: (key: string) => string;
}

interface SymbolRow extends MenuRow {
  readonly entry: SymbolEntry;
}

const EMPTY_QUERY_ROWS = 6;
const QUERY_ROWS = 8;

function rowsFor(query: string): readonly SymbolRow[] {
  const searching = query.trim().length > 0;
  const hits = searchSymbols(query, { recents: readRecentSymbols() }).slice(
    0,
    searching ? QUERY_ROWS : EMPTY_QUERY_ROWS,
  );
  return hits.map(({ entry, group }) => ({
    entry,
    key: entry.name,
    group: searching ? '' : SYMBOL_GROUP_LABEL_KEY[group],
    tile: { glyph: entry.char },
    label: `\\${entry.name}`,
    match: searching ? query.trim() : undefined,
  }));
}

export function symbolPalettePlugin(options: SymbolPaletteOptions = {}) {
  return caretMenuPlugin<SymbolRow>({
    key: symbolPaletteKey,
    reader: BACKSLASH_READER,
    translate: options.translate ?? editorText,
    listLabel: 'SymbolPaletteLabel',
    variant: 'symbols',
    rows: rowsFor,
    pick: (view, row, token) => {
      // Replacing the range keeps the marks the token was typed with.
      view.dispatch(asOwnUndoStep(view.state.tr.insertText(row.entry.char, token.from, token.to)));
      rememberSymbol(row.entry.name);
    },
    dismissOnNoMatch: false,
    picksOnBareTrigger: false,
  });
}
