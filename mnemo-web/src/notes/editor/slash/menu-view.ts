import type { IconName } from '@/components/icon/icon-registry';
import { getIconMarkup } from '@/components/icon/icon-registry';
import { getSettingValue } from '@/settings/store';
import './block-preview.css';

const ROOT = 'notes-slash-menu';

/** The switch on the Notes settings page. On by default. */
export const PREVIEW_SETTING = 'Editor.SlashPreviews';

/**
 * Enough lines for the largest sample (a table of three by three). The stylesheet hides what a block does not use.
 */
const SAMPLE_LINES = 9;

let instanceCount = 0;

export type MenuTile = { readonly icon: IconName } | { readonly glyph: string };

export interface MenuRow {
  readonly key: string;
  readonly group: string;
  readonly tile: MenuTile;
  readonly label: string;
  readonly description?: string;
  readonly aside?: string;
  readonly match?: string;
}

export interface MenuViewOptions {
  readonly variant?: 'blocks' | 'symbols';
  readonly search?: { readonly label: string };
}

export interface MenuView {
  readonly root: HTMLElement;
  readonly listId: string;
  readonly input: HTMLInputElement | null;
  rowId(index: number): string | null;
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

export function createMenuView(
  translate: (key: string) => string,
  listLabel: string,
  options: MenuViewOptions = {},
): MenuView {
  // Replays on each open because the menu is hidden with display none between opens.
  const root = element('div', `${ROOT} animate-menu-in`);
  root.setAttribute('data-hidden', '');
  root.dataset.variant = options.variant ?? 'blocks';
  // The editor keeps DOM focus so only the search field may take the press.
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

  const preview = element('div', `${ROOT}-preview`);
  const sample = element('div', `${ROOT}-sample`);
  const caption = element('div', `${ROOT}-caption`);
  if (root.dataset.variant === 'blocks') {
    preview.setAttribute('aria-hidden', 'true');
    preview.append(sample, caption);
    root.append(preview);
  }
  root.append(list, empty);
  document.body.appendChild(root);

  let rowElements: HTMLElement[] = [];
  let rendered: readonly MenuRow[] = [];

  function select(index: number): void {
    rowElements.forEach((el, i) => {
      const current = i === index;
      el.classList.toggle('is-selected', current);
      el.setAttribute('aria-selected', String(current));
    });
    const selected = rowElements[index];
    const row = rendered[index];
    if (preview.parentNode) {
      const shown = !!row?.description && getSettingValue(PREVIEW_SETTING, true);
      root.toggleAttribute('data-preview', shown);
      if (shown && sample.dataset.block !== row.key) {
        sample.dataset.block = row.key;
        const figure = element('span', `${ROOT}-figure`);
        figure.append(tile(row.tile));
        for (let line = 0; line < SAMPLE_LINES; line++) figure.append(element('i', ''));
        sample.replaceChildren(figure);
        caption.textContent = row.description ?? '';
      }
    }
    // jsdom has no scrollIntoView so the call is guarded.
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
    rendered = rows;
    list.replaceChildren();
    let lastGroup: string | null = null;
    rowElements = rows.map((row, i) => {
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
