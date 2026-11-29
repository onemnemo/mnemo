import { TURN_INTO_OPTIONS, type TurnIntoOption } from '../chrome/block-commands';
import type { DirectCommand, EditorCommand } from '../commands/catalog';
import { getIconMarkup } from '@/components/icon/icon-registry';
import { BACKGROUND_SWATCHES, TEXT_SWATCHES, type SwatchCell } from './palette';

export const ROOT = 'notes-formatting-toolbar';

let instanceCount = 0;

const TOOLTIP_KEYS: Readonly<Record<string, string>> = {
  'editor.bold': 'BoldTooltip',
  'editor.italic': 'ItalicTooltip',
  'editor.underline': 'UnderlineTooltip',
  'editor.strikethrough': 'StrikethroughTooltip',
  'editor.link': 'LinkTooltip',
  'editor.highlight': 'HighlightTooltip',
  'editor.code': 'InlineCodeTooltip',
  'editor.subscript': 'SubscriptTooltip',
  'editor.superscript': 'SuperscriptTooltip',
  'editor.equation': 'EquationTooltip',
  'editor.clearMarks': 'ClearFormattingTooltip',
};

const BUTTON_GROUPS: readonly (readonly string[])[] = [
  ['editor.bold', 'editor.italic', 'editor.underline', 'editor.strikethrough', 'editor.highlight'],
  ['editor.code', 'editor.equation', 'editor.link'],
  ['editor.subscript', 'editor.superscript', 'editor.clearMarks'],
];

const COLOR_BEFORE_GROUP = 0;

export const BLOCK_ICONS: Readonly<Record<string, string>> = {
  text: 'notes/text',
  heading1: 'notes/heading-1',
  heading2: 'notes/heading-2',
  heading3: 'notes/heading-3',
  bullet: 'notes/bullet-list',
  numbered: 'notes/numbered-list',
  checklist: 'notes/todo',
  quote: 'notes/quote',
  code: 'notes/code',
};

export type ToolbarButton =
  | { readonly kind: 'command'; readonly el: HTMLButtonElement; readonly command: DirectCommand }
  | { readonly kind: 'link'; readonly el: HTMLButtonElement };

export interface SwatchCellButton {
  readonly el: HTMLButtonElement;
  readonly cell: SwatchCell;
}

export interface BlockItem {
  readonly el: HTMLButtonElement;
  readonly option: TurnIntoOption;
}

export interface ToolbarDom {
  readonly root: HTMLElement;
  readonly blockButton: HTMLButtonElement | null;
  readonly blockIcon: HTMLElement | null;
  readonly blockLabel: HTMLElement | null;
  readonly colorButton: HTMLButtonElement;
  readonly buttons: readonly ToolbarButton[];
  readonly controls: readonly HTMLButtonElement[];
  readonly popover: HTMLElement;
  readonly textCells: readonly SwatchCellButton[];
  readonly backgroundCells: readonly SwatchCellButton[];
}

export function iconSpan(name: string | undefined): HTMLElement {
  const span = document.createElement('span');
  span.className = `${ROOT}-icon`;
  if (name) {
    const markup = getIconMarkup(name);
    if (markup) span.innerHTML = markup;
  }
  return span;
}

function divider(): HTMLElement {
  const el = document.createElement('div');
  el.className = `${ROOT}-divider`;
  return el;
}

function buildSwatchRow(
  cells: readonly SwatchCell[],
  variant: 'text' | 'background',
  translate: (key: string) => string,
  headerId: string,
): { readonly row: HTMLElement; readonly cellButtons: readonly SwatchCellButton[] } {
  const row = document.createElement('div');
  row.className = `${ROOT}-swatch-row`;
  row.setAttribute('role', 'group');
  row.setAttribute('aria-labelledby', headerId);
  const cellButtons = cells.map((cell): SwatchCellButton => {
    const el = document.createElement('button');
    el.type = 'button';
    el.className = `${ROOT}-swatch-cell`;
    el.tabIndex = -1;
    el.dataset.token = cell.token ?? 'none';
    if (cell.cssVar) el.style.setProperty('--swatch-cell-color', `var(${cell.cssVar})`);

    if (variant === 'text') {
      el.classList.add(`${ROOT}-swatch-cell-glyph`);
      el.textContent = 'A';
    } else if (cell.cssVar) {
      el.classList.add(`${ROOT}-swatch-cell-filled`);
    } else {
      el.appendChild(iconSpan('formatting-toolbar/ban'));
    }

    if (cell.labelKey) el.title = translate(cell.labelKey);
    row.appendChild(el);
    return { el, cell };
  });
  return { row, cellButtons };
}

export function buildBlockPopover(translate: (key: string) => string): { popover: HTMLElement; items: BlockItem[] } {
  const popover = document.createElement('div');
  popover.className = `${ROOT}-turn-popover animate-menu-in`;
  popover.setAttribute('role', 'menu');
  popover.setAttribute('aria-label', translate('TurnInto'));
  const items = TURN_INTO_OPTIONS.map((option): BlockItem => {
    const el = document.createElement('button');
    el.type = 'button';
    el.className = `${ROOT}-turn-item`;
    el.tabIndex = -1;
    el.setAttribute('role', 'menuitemradio');
    el.setAttribute('aria-checked', 'false');
    el.dataset.option = option.id;
    const label = document.createElement('span');
    label.className = `${ROOT}-turn-label`;
    label.textContent = translate(option.labelKey);
    const tick = iconSpan('common/check');
    tick.classList.add(`${ROOT}-turn-tick`);
    el.append(iconSpan(BLOCK_ICONS[option.id]), label, tick);
    popover.appendChild(el);
    return { el, option };
  });
  return { popover, items };
}

function buildLeadControls(
  root: HTMLElement,
  controls: HTMLButtonElement[],
): Pick<ToolbarDom, 'blockButton' | 'blockIcon' | 'blockLabel'> {
  const blockButton = document.createElement('button');
  blockButton.type = 'button';
  blockButton.className = `${ROOT}-block`;
  blockButton.tabIndex = -1;
  blockButton.dataset.command = 'block-type';
  blockButton.setAttribute('aria-haspopup', 'menu');
  blockButton.setAttribute('aria-expanded', 'false');
  const blockIcon = iconSpan('notes/text');
  const blockLabel = document.createElement('span');
  blockLabel.className = `${ROOT}-block-label`;
  blockButton.append(blockIcon, blockLabel, iconSpan('common/chevron-down'));
  root.append(blockButton, divider());
  controls.push(blockButton);
  return { blockButton, blockIcon, blockLabel };
}

export function buildToolbarDom(
  commandsById: ReadonlyMap<string, EditorCommand>,
  translate: (key: string) => string,
  withBlockType: boolean,
): ToolbarDom {
  const root = document.createElement('div');
  root.className = `${ROOT} animate-menu-in`;
  root.setAttribute('data-hidden', '');
  root.setAttribute('role', 'toolbar');
  root.setAttribute('aria-orientation', 'horizontal');
  root.setAttribute('aria-label', translate('FormattingToolbar'));
  // One guard at the root keeps focus and the selection in the editor.
  root.addEventListener('mousedown', (event) => event.preventDefault());

  const controls: HTMLButtonElement[] = [];
  const lead = withBlockType
    ? buildLeadControls(root, controls)
    : { blockButton: null, blockIcon: null, blockLabel: null };

  const colorButton = document.createElement('button');
  colorButton.type = 'button';
  colorButton.className = `${ROOT}-color`;
  colorButton.tabIndex = -1;
  colorButton.setAttribute('aria-haspopup', 'true');
  colorButton.setAttribute('aria-expanded', 'false');
  colorButton.title = translate('Color');
  colorButton.setAttribute('aria-label', colorButton.title);
  const colorIcon = iconSpan('formatting-toolbar/color');
  colorIcon.classList.add(`${ROOT}-color-glyph`);
  colorButton.appendChild(colorIcon);

  const buttons: ToolbarButton[] = [];
  BUTTON_GROUPS.forEach((ids, index) => {
    if (index > 0) root.appendChild(divider());
    if (index === COLOR_BEFORE_GROUP) {
      root.append(colorButton, divider());
      controls.push(colorButton);
    }
    for (const id of ids) {
      const el = document.createElement('button');
      el.type = 'button';
      el.className = `${ROOT}-btn`;
      el.dataset.command = id;
      el.tabIndex = -1;
      const tooltipKey = TOOLTIP_KEYS[id];
      if (tooltipKey) {
        el.title = translate(tooltipKey);
        el.setAttribute('aria-label', el.title);
      }

      if (id === 'editor.link') {
        el.setAttribute('aria-haspopup', 'true');
        el.setAttribute('aria-pressed', 'false');
        el.appendChild(iconSpan('formatting-toolbar/link'));
        root.appendChild(el);
        buttons.push({ kind: 'link', el });
        controls.push(el);
        continue;
      }

      const command = commandsById.get(id);
      if (!command || command.kind !== 'direct') continue;
      if (command.isActive) el.setAttribute('aria-pressed', 'false');
      el.appendChild(iconSpan(id === 'editor.equation' ? 'notes/equation' : command.icon));
      root.appendChild(el);
      buttons.push({ kind: 'command', el, command });
      controls.push(el);
    }
  });
  const first = controls[0] as HTMLButtonElement | undefined;
  if (first) first.tabIndex = 0;

  const popover = document.createElement('div');
  popover.className = `${ROOT}-swatch-popover animate-menu-in`;
  popover.setAttribute('data-hidden', '');

  const scope = `${ROOT}-${String(++instanceCount)}`;
  const textHeader = document.createElement('div');
  textHeader.className = `${ROOT}-swatch-header`;
  textHeader.id = `${scope}-text-header`;
  textHeader.textContent = translate('TextColor');
  const backgroundHeader = document.createElement('div');
  backgroundHeader.className = `${ROOT}-swatch-header`;
  backgroundHeader.id = `${scope}-background-header`;
  backgroundHeader.textContent = translate('BackgroundColor');

  const text = buildSwatchRow(TEXT_SWATCHES, 'text', translate, textHeader.id);
  const background = buildSwatchRow(BACKGROUND_SWATCHES, 'background', translate, backgroundHeader.id);
  popover.append(textHeader, text.row, backgroundHeader, background.row);
  root.appendChild(popover);

  return {
    root,
    ...lead,
    colorButton,
    buttons,
    controls,
    popover,
    textCells: text.cellButtons,
    backgroundCells: background.cellButtons,
  };
}
