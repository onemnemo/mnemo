import { PluginKey } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';
import type { BlockRegistry } from '../registry/build';
import type { EditorServices } from '../registry/types';
import { caretMenuPlugin, type CaretTrigger } from './caret-menu';
import { readToken, type TokenReader, type TriggerToken } from './caret-token';
import { registerInsertHost } from './insert-menu';
import { availableRows, buildRows, type SlashRow } from './rows';
import { editorText } from '../editor-text';
import { runRow } from './run-row';
import { matchesQuery } from './search';

export const slashMenuKey = new PluginKey<CaretTrigger | null>('mnemo-slash-menu');

const SLASH_READER: TokenReader = { trigger: '/', spaces: true, skipsTableCells: true };

export interface SlashMenuOptions {
  readonly translate?: (key: string) => string;
  readonly services?: EditorServices;
}

function pickRow(
  view: EditorView,
  row: SlashRow,
  token: TriggerToken,
  services: EditorServices | undefined,
): void {
  runRow(view, row.entry, services, view.state.tr.delete(token.from, token.to), () => {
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
    rows: (query) =>
      availableRows(allRows, options.services).filter((row) => matchesQuery(row.candidates, query)),
    pick: (view, row, token) => {
      pickRow(view, row, token, options.services);
    },
    dismissOnNoMatch: true,
    picksOnBareTrigger: true,
    attach: (view) =>
      registerInsertHost(view, { registry, rows: allRows, services: options.services, translate }),
  });
}
