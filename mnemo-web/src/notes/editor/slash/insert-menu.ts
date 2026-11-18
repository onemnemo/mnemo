/**
 * The insert menu: the block list opened from the gutter's plus, with a search
 * field of its own because focus is not in the text. It offers the slash menu's
 * rows and runs the same row code, so a block never exists behind one door and
 * not the other. A pick puts the block under the one the menu was opened on and
 * the caret in it.
 */

import type { EditorState, Transaction } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';
import { openTransientFocus } from '../focus';
import { insertBlockBelow, locateBlock } from '../chrome/block-commands';
import { placeMenu, type Rect } from '../floating/position';
import type { BlockRegistry } from '../registry/build';
import type { EditorServices } from '../registry/types';
import { useI18nStore } from '../../../i18n/store';
import { createTranslate } from '../../../i18n/translate';
import { createMenuView } from './menu-view';
import type { SlashRow } from './rows';
import { OPEN_SYMBOL_PICKER, runRow, type SymbolPickerRequest } from './run-row';
import { matchesQuery } from './search';

export interface InsertHost {
  readonly registry: BlockRegistry;
  readonly rows: readonly SlashRow[];
  readonly services: EditorServices | undefined;
  readonly translate: (key: string) => string;
}

export interface InsertMenuOptions {
  /** Replaces the host the slash menu registered, for a test. */
  readonly host?: InsertHost;
}

const hosts = new WeakMap<EditorView, InsertHost>();
const openMenus = new WeakMap<EditorView, () => void>();

/** Lets the slash menu plugin hand its rows and services to the insert menu of the same view. */
export function registerInsertHost(view: EditorView, host: InsertHost): () => void {
  hosts.set(view, host);
  return () => {
    openMenus.get(view)?.();
    hosts.delete(view);
  };
}

/**
 * Opens the insert menu under `anchor`, for the block at `blockPos`. Returns
 * false when the editor has no slash menu to borrow rows from.
 */
export function openInsertMenu(
  view: EditorView,
  anchor: Rect,
  blockPos: number,
  options: InsertMenuOptions = {},
): boolean {
  const found = options.host ?? hosts.get(view);
  if (!found) return false;
  const host: InsertHost = found;
  openMenus.get(view)?.();

  const sid = String(view.state.doc.nodeAt(blockPos)?.attrs.sid ?? '');
  const translate = createTranslate(useI18nStore.getState().bundle);
  const menu = createMenuView(host.translate, 'SlashMenuLabel', {
    search: { label: translate('NotesEditor', 'InsertMenuSearch') },
  });
  const input = menu.input;
  if (!input) return false;
  const scope = openTransientFocus(view);

  let rows: readonly SlashRow[] = host.rows;
  let index = 0;
  let closed = false;

  const syncAria = (): void => {
    input.setAttribute('role', 'combobox');
    input.setAttribute('aria-expanded', 'true');
    input.setAttribute('aria-controls', menu.listId);
    const active = menu.rowId(index);
    if (active) input.setAttribute('aria-activedescendant', active);
    else input.removeAttribute('aria-activedescendant');
  };

  const place = (): void => {
    menu.root.style.maxHeight = '';
    const size = { width: menu.root.offsetWidth, height: menu.root.offsetHeight };
    const placement = placeMenu(anchor, size, { width: window.innerWidth, height: window.innerHeight });
    menu.root.style.maxHeight = `${String(placement.maxHeight)}px`;
    menu.root.style.top = `${String(placement.top)}px`;
    menu.root.style.left = `${String(placement.left)}px`;
  };

  const choose = (at: number): void => {
    if (at === index || at < 0 || at >= rows.length) return;
    index = at;
    menu.select(index);
    syncAria();
  };

  function render(): void {
    menu.render(rows, index, pick, choose);
    syncAria();
    place();
  }

  function close(): void {
    if (closed) return;
    closed = true;
    document.removeEventListener('pointerdown', onOutsidePointer, true);
    window.removeEventListener('scroll', onViewportChange, true);
    window.removeEventListener('resize', onViewportChange);
    menu.destroy();
    if (openMenus.get(view) === dismiss) openMenus.delete(view);
  }

  /** Abandoned from inside, so the caret goes back to where it was. */
  function cancel(): void {
    if (closed) return;
    close();
    scope.restore();
  }

  /** Taken away from outside, so focus stays wherever the press put it. */
  function dismiss(): void {
    if (closed) return;
    close();
    scope.release();
  }

  function pick(at: number): void {
    const row = rows[at];
    if (!row || closed) return;
    close();
    const stageOn = (state: EditorState): Transaction | null => {
      const located = locateBlock(state, host.registry, blockPos, sid);
      return located ? insertBlockBelow(state, located) : null;
    };
    const stage = (): Transaction | null => stageOn(view.state);
    const initial = stage();
    scope.restore();
    if (!initial) return;
    const request: SymbolPickerRequest = { anchor, prepare: stageOn };
    runRow(view, row.entry, host.services, initial, stage, () => {
      view.dispatch(view.state.tr.setMeta(OPEN_SYMBOL_PICKER, request));
    });
  }

  function onOutsidePointer(event: PointerEvent): void {
    if (event.target instanceof Node && menu.root.contains(event.target)) return;
    dismiss();
  }

  function onViewportChange(event?: Event): void {
    if (event?.target instanceof Node && menu.root.contains(event.target)) return;
    dismiss();
  }

  input.addEventListener('input', () => {
    rows = host.rows.filter((row) => matchesQuery(row.candidates, input.value));
    index = 0;
    render();
  });
  menu.root.addEventListener('keydown', (event) => {
    if (event.isComposing || event.keyCode === 229) return;
    if (event.key === 'Tab' && event.shiftKey) return;
    switch (event.key) {
      case 'ArrowDown':
        choose(Math.min(rows.length - 1, index + 1));
        break;
      case 'ArrowUp':
        choose(Math.max(0, index - 1));
        break;
      case 'Enter':
      case 'Tab':
        pick(index);
        break;
      case 'Escape':
        cancel();
        break;
      default:
        return;
    }
    event.preventDefault();
    event.stopPropagation();
  });

  document.addEventListener('pointerdown', onOutsidePointer, true);
  window.addEventListener('scroll', onViewportChange, true);
  window.addEventListener('resize', onViewportChange);
  openMenus.set(view, dismiss);

  menu.root.removeAttribute('data-hidden');
  render();
  input.focus();
  return true;
}
