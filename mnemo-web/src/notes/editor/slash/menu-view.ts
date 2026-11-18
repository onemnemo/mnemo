/**
 * The DOM of a caret-anchored menu: a floating palette of rows, its group
 * headings and its selection, and nothing else. It knows what to draw and
 * which row is current; when to open, what the query is and what a pick does
 * all belong to the plugin that owns the rows.
 *
 * Each row is an icon, a name and, on the right, a quiet aside: the markdown
 * shortcut for a block row, the LaTeX name for a symbol row. A one-line
 * description can be drawn under the name, but is off by default. The icon is
 * a project icon for a block row and a glyph for a symbol row; both draw the
 * same way otherwise, which is what lets the slash menu, the insert menu and
 * the symbol palette share one view and one stylesheet.
 */

import type { IconName } from '../../../components/icon/icon-registry';
import { getIconMarkup } from '../../../components/icon/icon-registry';

const ROOT = 'notes-slash-menu';

/** Whether a row draws its one-line description under the name. */
export const SHOW_ROW_DESCRIPTIONS = false;

/** Distinguishes one editor's rows from another's on the same page. */
let instanceCount = 0;

export type MenuTile = { readonly icon: IconName } | { readonly glyph: string };

export interface MenuRow {
  /** Stable name of the row, written to `data-row` so a test finds it without its text. */
  readonly key: string;
  /** i18n key of the section heading the row files under. */
  readonly group: string;
  readonly tile: MenuTile;
  /** Resolved once, so the language is read at build and matching agrees with it. */
  readonly label: string;
  /** The one-line description, resolved in the same pass; empty draws nothing. */
  readonly description: string;
  /** Quiet text on the right of the row; empty draws nothing. */
  readonly aside?: string;
  /** Part of the label to draw in full ink, the matched part of a query. */
  readonly match?: string;
}

export interface MenuViewOptions {
  /** `symbols` is the narrow list the backslash opens. */
  readonly variant?: 'blocks' | 'symbols';
  /** Puts a search field above the list, for a menu whose query has no text to live in. */
  readonly search?: { readonly label: string };
  readonly descriptions?: boolean;
}

export interface MenuView {
  readonly root: HTMLElement;
  /**
   * The list's own id. DOM focus stays in the editor while the menu is open, so
   * the editor is what has to point at this list for a screen reader to follow
   * along; it cannot be found by walking up from the focused element, because
   * the menu is a sibling of the editor rather than inside it.
   */
  readonly listId: string;
  /** The search field, when the menu was made with one. */
  readonly input: HTMLInputElement | null;
  /** The id of the row at `index`, or null when there is no such row. */
  rowId(index: number): string | null;
  /**
   * Redraws the rows and selects `index`. A row click reports its own index,
   * and so does a row the pointer moves onto: the highlight belongs to whoever
   * touched the list last, so hover and the arrow keys can never mark two rows
   * as chosen at once.
   */
  render(
    rows: readonly MenuRow[],
    index: number,
    onPick: (index: number) => void,
    onHover: (index: number) => void,
  ): void;
  select(index: number): void;
  destroy(): void;
}

function element(tag: string, className: string, text?: string): HTMLElement {
  const el = document.createElement(tag);
  el.className = className;
  if (text !== undefined) el.textContent = text;
  return el;
}

/**
 * @param translate resolves the group headings and the list's name
 * @param listLabel i18n key naming the list for a screen reader
 */
export function createMenuView(
  translate: (key: string) => string,
  listLabel: string,
  options: MenuViewOptions = {},
): MenuView {
  const descriptions = options.descriptions ?? SHOW_ROW_DESCRIPTIONS;
  // `scroll-thin` is the app's own scrollbar. The menu is the one place in the
  // note that scrolls without it otherwise, and a system scrollbar down the side
  // of a floating palette is the loudest thing in it. The menu-in replays on
  // every open by itself: the menu is hidden with `display: none` between them,
  // and an element coming back from that starts its animations again.
  const root = element('div', `${ROOT} animate-menu-in`);
  root.setAttribute('data-hidden', '');
  root.dataset.variant = options.variant ?? 'blocks';
  // The editor keeps DOM focus and, with it, the caret the query is typed at.
  // A search field is the one thing in here that has to take the press.
  root.addEventListener('mousedown', (event) => {
    if (event.target !== input) event.preventDefault();
  });

  let input: HTMLInputElement | null = null;
  if (options.search) {
    const bar = element('div', `${ROOT}-search`);
    input = document.createElement('input');
    input.type = 'text';
    input.className = `${ROOT}-search-input`;
    input.setAttribute('aria-label', options.search.label);
    input.setAttribute('placeholder', options.search.label);
    input.autocomplete = 'off';
    input.spellcheck = false;
    bar.append(input);
    root.append(bar);
  }

  const listId = `${ROOT}-list-${String(++instanceCount)}`;
  const list = element('div', `${ROOT}-list scroll-thin`);
  list.id = listId;
  list.setAttribute('role', 'listbox');
  list.setAttribute('aria-label', translate(listLabel));
  const empty = element('div', `${ROOT}-empty`, translate('NoSuggestions'));
  empty.setAttribute('data-hidden', '');

  root.append(list, empty);
  document.body.appendChild(root);

  let rowElements: HTMLElement[] = [];

  function select(index: number): void {
    rowElements.forEach((el, i) => {
      const current = i === index;
      el.classList.toggle('is-selected', current);
      el.setAttribute('aria-selected', String(current));
    });
    const selected = rowElements[index];
    // Keeps the current row in view when the arrow keys walk past the fold.
    // `scrollIntoView` is not available in jsdom, so this is guarded rather
    // than assumed present.
    if (selected && typeof selected.scrollIntoView === 'function') {
      selected.scrollIntoView({ block: 'nearest' });
    }
  }

  function tile(kind: MenuTile): HTMLElement {
    const span = element('span', `${ROOT}-row-tile`);
    if ('glyph' in kind) {
      span.classList.add(`${ROOT}-row-glyph`);
      span.textContent = kind.glyph;
      return span;
    }
    const markup = getIconMarkup(kind.icon);
    if (markup) span.innerHTML = markup;
    return span;
  }

  function render(
    rows: readonly MenuRow[],
    index: number,
    onPick: (i: number) => void,
    onHover: (i: number) => void,
  ): void {
    list.replaceChildren();
    let lastGroup: string | null = null;
    rowElements = rows.map((row, i) => {
      // A heading over the first row of each new section, drawn as its own
      // element so a hovered or selected row cannot pick it up.
      if (row.group !== lastGroup) {
        lastGroup = row.group;
        if (row.group.length > 0) list.appendChild(element('div', `${ROOT}-group`, translate(row.group)));
      }

      const el = element('div', `${ROOT}-row`);
      el.id = `${listId}-row-${String(i)}`;
      el.setAttribute('role', 'option');
      el.dataset.row = row.key;

      const text = element('span', `${ROOT}-row-text`);
      const name = element('span', `${ROOT}-row-name`);
      const at = row.match ? row.label.toLowerCase().indexOf(row.match.toLowerCase()) : -1;
      if (row.match && at >= 0) {
        name.append(
          row.label.slice(0, at),
          element('span', `${ROOT}-row-match`, row.label.slice(at, at + row.match.length)),
          row.label.slice(at + row.match.length),
        );
      } else {
        name.textContent = row.label;
      }
      text.appendChild(name);
      if (descriptions && row.description.length > 0) {
        text.appendChild(element('span', `${ROOT}-row-desc`, row.description));
      }
      el.append(tile(row.tile), text);
      if (row.aside) el.appendChild(element('span', `${ROOT}-row-aside`, row.aside));

      el.addEventListener('mousedown', () => {
        onPick(i);
      });
      el.addEventListener('mouseenter', () => {
        onHover(i);
      });
      list.appendChild(el);
      return el;
    });
    empty.toggleAttribute('data-hidden', rows.length > 0);
    select(index);
  }

  return {
    root,
    listId,
    input,
    rowId(index): string | null {
      return rowElements[index]?.id ?? null;
    },
    render,
    select,
    destroy(): void {
      root.remove();
    },
  };
}
