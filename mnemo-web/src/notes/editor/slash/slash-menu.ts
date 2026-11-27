/**
 * The slash menu: type `/` at a word boundary and pick what the block becomes.
 *
 * Rows come from the block registry, so a block type offers itself and the
 * menu has no list of its own to drift from. Their order is the registry's,
 * which already reads Text, headings, lists, quote, then the inserts.
 *
 * A pick takes the typed `/query` out of the line before the row runs, so the
 * row sees the line as content alone and only ever converts or places a block
 * around what the user wrote: a query at the start of an empty line leaves
 * nothing behind and the block simply changes type, as on the desktop, while
 * a query typed after a sentence leaves the sentence where it was. The row's
 * own step is then composed onto that deletion, so one press of undo gives
 * the typed query back along with the block type.
 */

import { PluginKey } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';
import type { BlockRegistry } from '../registry/build';
import type { EditorServices } from '../registry/types';
import { caretMenuPlugin, type CaretTrigger } from './caret-menu';
import { readToken, type TokenReader, type TriggerToken } from './caret-token';
import { registerInsertHost } from './insert-menu';
import { buildRows, type SlashRow } from './rows';
import { editorText } from '../editor-text';
import { runRow } from './run-row';
import { matchesQuery } from './search';

export const slashMenuKey = new PluginKey<CaretTrigger | null>('mnemo-slash-menu');

/** A query may hold a space: `/heading 3` is how the level is reached. */
const SLASH_READER: TokenReader = { trigger: '/', spaces: true };

export interface SlashMenuOptions {
  /** Injected so a test asserts on stable keys, not on the shipped bundle. */
  readonly translate?: (key: string) => string;
  /**
   * Handed on to the row that is picked. Only the rows that reach outside the
   * document need it, the page row has to create a note before it has anything
   * to point a card at; the rest ignore it.
   */
  readonly services?: EditorServices;
}

function pickRow(
  view: EditorView,
  row: SlashRow,
  token: TriggerToken,
  services: EditorServices | undefined,
): void {
  runRow(view, row.entry, services, view.state.tr.delete(token.from, token.to), () => {
    // The query is taken out of the document as it is now, provided the caret is still on it.
    const trigger = slashMenuKey.getState(view.state);
    const live = trigger ? readToken(view.state, SLASH_READER, trigger.pos) : null;
    return live ? view.state.tr.delete(live.from, live.to) : null;
  });
}

export function slashMenuPlugin(registry: BlockRegistry, options: SlashMenuOptions = {}) {
  const translate = options.translate ?? editorText;
  const allRows = buildRows(registry.slash, translate);

  return caretMenuPlugin<SlashRow>({
    key: slashMenuKey,
    reader: SLASH_READER,
    translate,
    listLabel: 'SlashMenuLabel',
    rows: (query) => allRows.filter((row) => matchesQuery(row.candidates, query)),
    pick: (view, row, token) => {
      pickRow(view, row, token, options.services);
    },
    // A query nothing can match is not a command any more, it is a path, a
    // date or a route the user is writing. The menu stands down and the
    // trigger with it, so Enter, the arrows, Home and End go back to the
    // editor instead of being swallowed by a list with nothing in it.
    dismissOnNoMatch: true,
    picksOnBareTrigger: true,
    attach: (view) =>
      registerInsertHost(view, { registry, rows: allRows, services: options.services, translate }),
  });
}
