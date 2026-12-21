// Each entry holds what it dispatches and announces so neither caller reimplements a verb.

import type { EditorState, Transaction } from 'prosemirror-state';
import type { Node as PMNode } from 'prosemirror-model';
import type { EditorView } from 'prosemirror-view';

import type { IconName } from '@/components/icon/icon-registry';
import type { TranslateFn } from '@/i18n/types';

import { sidsWithin } from '../../selection/block-selection';
import { getBlockSelection } from '../../selection/block-selection-plugin';
import { buildDeleteSelected } from '../../selection/delete-selected';
import type { BlockRegistry } from '../registry/build';
import { dispatchBlockChange, type DatabaseCopies } from '../commands/database-change';
import { isListItem, lineText } from '../blocks/shared';
import {
  canIndent,
  canOutdent,
  canTurnInto,
  deleteBlock,
  duplicateBlock,
  indentBlock,
  isCurrentType,
  locateBlock,
  moveBlockDown,
  moveBlockUp,
  outdentBlock,
  turnInto,
  TURN_INTO_OPTIONS,
  type BlockLocation,
} from './block-commands';
import { isCalloutNode } from './callout-icon';
import { openCalloutIcon } from './callout-icon-request';

/** The same NotesEditor keys the slash menu uses. */
const BLOCK_LABEL_KEYS: Record<string, string> = {
  paragraph: 'Text',
  quote: 'Quote',
  bulletItem: 'BulletList',
  numberedItem: 'NumberedList',
  checklistItem: 'Checklist',
  codeBlock: 'Code',
  divider: 'Divider',
  image: 'Image',
  equationBlock: 'Equation',
  twoColumn: 'TwoColumn',
  columnGroup: 'TwoColumn',
  page: 'Page',
  database: 'Database',
  sketch: 'Sketch',
  callout: 'Callout',
  table: 'Table',
  // Rows and cells get no handle so they fall through to the generic label.
};

export function blockLabel(node: PMNode, t: TranslateFn): string {
  const name = node.type.name;
  if (name === 'heading') {
    // Only four heading levels have names. Deeper ones read as the last.
    const level = Math.min(Math.max(Number(node.attrs.level ?? 1), 1), 4);
    return t('NotesEditor', `Heading${String(level)}`);
  }
  return t('NotesEditor', BLOCK_LABEL_KEYS[name] ?? 'Block');
}

export function blockIcon(node: PMNode, registry: BlockRegistry): IconName {
  // A column group reads as the two-column it holds.
  const name = node.type.name === 'columnGroup' ? 'twoColumn' : node.type.name;
  const entries = registry.slash.filter((entry) => entry.nodeName === name);
  const entry =
    name === 'heading'
      ? entries.find((candidate) => candidate.label === `Heading${String(Math.min(Math.max(Number(node.attrs.level ?? 1), 1), 4))}`)
      : entries[0];
  return entry?.icon ?? 'notes/text';
}

const PREVIEW_LENGTH = 40;

export function blockPreview(node: PMNode, t: TranslateFn): string {
  const text = lineText(node).replace(/\s+/g, ' ').trim();
  if (text === '') return blockLabel(node, t);
  return text.length > PREVIEW_LENGTH ? `${text.slice(0, PREVIEW_LENGTH).trimEnd()}\u2026` : text;
}

export interface BlockMenuVerb {
  readonly kind: 'verb';
  readonly id: string;
  readonly label: string;
  readonly icon?: IconName;
  readonly danger?: boolean;
  /**
   * For submenu rows only: a row that is one choice among its siblings. The gutter and right-click menus draw
   * those rows as one radio group, so the current choice shows a trailing check.
   */
  readonly checked?: boolean;
  readonly disabled?: boolean;
  /** Null when another live region already speaks. */
  readonly announce: string | null;
  readonly build: (state: EditorState, loc: BlockLocation, copies?: DatabaseCopies) => Transaction | null;
}

/** A row that opens a layer rather than dispatching a transaction. The menu closes first so the caller passes the request on. */
export interface BlockMenuRequest {
  readonly kind: 'request';
  readonly id: string;
  readonly label: string;
  readonly icon?: IconName;
  readonly request: 'calloutIcon';
}

/** A row that runs a callback instead of building a transaction. It is re-located the same way a verb is. */
export interface BlockMenuAction {
  readonly kind: 'action';
  readonly id: string;
  readonly label: string;
  readonly icon?: IconName;
  readonly danger?: boolean;
  readonly checked?: boolean;
  readonly disabled?: boolean;
  run(view: EditorView, loc: BlockLocation): void | Promise<void>;
}

export type BlockMenuChoice = BlockMenuVerb | BlockMenuAction;

/** The id of the checked row when the rows are one radio group, otherwise null. */
export function radioValue(items: readonly (BlockMenuChoice | BlockMenuSeparator)[]): string | null {
  if (!items.some((item) => item.kind === 'verb' && item.checked !== undefined)) return null;
  return items.find((item) => item.kind === 'verb' && item.checked === true)?.id ?? '';
}

export interface BlockMenuSeparator {
  readonly kind: 'separator';
  readonly id: string;
}

export type BlockMenuEntry =
  | BlockMenuVerb
  | BlockMenuAction
  | BlockMenuRequest
  | {
      readonly kind: 'submenu';
      readonly id: string;
      readonly label: string;
      readonly icon?: IconName;
      readonly items: readonly (BlockMenuChoice | BlockMenuSeparator)[];
    }
  | BlockMenuSeparator;

/**
 * A null location disables the sibling rows. Each verb re-locates its block when run.
 */
export function blockMenuItems({
  state,
  registry,
  node,
  location,
  t,
}: {
  state: EditorState;
  registry: BlockRegistry;
  node: PMNode;
  location: BlockLocation | null;
  t: TranslateFn;
}): readonly BlockMenuEntry[] {
  const ne = (key: string, params?: Record<string, string | number>) => t('NotesEditor', key, params);

  const selected = getBlockSelection(state).selected;
  const leaves = location ? sidsWithin(state.doc, registry, location.pos, location.node) : [];
  const inSelection = selected.size > 0 && leaves.some((sid) => selected.has(sid));

  const entries: BlockMenuEntry[] = [];

  entries.push(
    {
      kind: 'verb',
      id: 'move-up',
      label: t('Notes', 'MoveUp'),
      icon: 'common/arrow-up',
      disabled: !location?.prev,
      announce: ne('BlockMovedUp'),
      build: (s, loc) => moveBlockUp(s, loc),
    },
    {
      kind: 'verb',
      id: 'move-down',
      label: t('Notes', 'MoveDown'),
      icon: 'common/arrow-down',
      disabled: !location?.next,
      announce: ne('BlockMovedDown'),
      build: (s, loc) => moveBlockDown(s, loc),
    },
    {
      kind: 'verb',
      id: 'duplicate',
      label: t('Notes', 'Duplicate'),
      icon: 'common/copy',
      announce: ne('BlockDuplicated'),
      build: (s, loc, copies) => duplicateBlock(s, loc, copies),
    },
  );

  // The moves are the keyboard's own so Tab and the menu agree.
  if (isListItem(node) || (location !== null && canOutdent(location))) {
    entries.push(
      {
        kind: 'verb',
        id: 'indent',
        label: t('Notes', 'Indent'),
        icon: 'common/chevron-right',
        disabled: !location || !canIndent(location),
        announce: ne('BlockIndented'),
        build: (s, loc) => indentBlock(s, loc),
      },
      {
        kind: 'verb',
        id: 'outdent',
        label: t('Notes', 'Outdent'),
        icon: 'common/chevron-left',
        disabled: !location || !canOutdent(location),
        announce: ne('BlockOutdented'),
        build: (s, loc) => outdentBlock(s, loc),
      },
    );
  }

  // The only way to set a glyph on a callout that has none.
  if (isCalloutNode(node)) {
    entries.push({
      kind: 'request',
      id: 'callout-icon',
      label: ne('CalloutIcon'),
      icon: 'notes/emoji',
      request: 'calloutIcon',
    });
  }

  if (canTurnInto(node)) {
    const items: (BlockMenuVerb | BlockMenuSeparator)[] = [];
    TURN_INTO_OPTIONS.forEach((option, index) => {
      if (index > 0 && TURN_INTO_OPTIONS[index - 1].group !== option.group) {
        items.push({ kind: 'separator', id: `turn-into.sep.${String(index)}` });
      }
      const label = ne(option.labelKey);
      items.push({
        kind: 'verb',
        id: `turn-into.${option.id}`,
        label,
        icon: option.icon,
        checked: isCurrentType(node, option),
        announce: ne('TurnedIntoFormat', { 0: label }),
        build: (s, loc) => turnInto(s, loc, option),
      });
    });
    entries.push({ kind: 'submenu', id: 'turn-into', label: ne('TurnInto'), icon: 'common/file-text', items });
  }

  entries.push({ kind: 'separator', id: 'sep.delete' });

  entries.push(
    inSelection
      ? {
          kind: 'verb',
          id: 'delete',
          label:
            selected.size > 1 ? ne('DeleteBlocksFormat', { 0: selected.size }) : t('Common', 'Delete'),
          icon: 'common/trash',
          danger: true,
          // The selection announcer speaks the clear. This stays quiet to avoid a double announcement.
          announce: null,
          build: (s) => buildDeleteSelected(s, registry, selected),
        }
      : {
          kind: 'verb',
          id: 'delete',
          label: t('Common', 'Delete'),
          icon: 'common/trash',
          danger: true,
          // Kept disabled since the document cannot be empty.
          disabled: (location?.parentPos ?? 0) < 0 && state.doc.childCount <= 1 && selected.size === 0,
          announce: ne('BlockDeleted'),
          build: (s, loc) => deleteBlock(s, loc),
        },
  );

  return entries;
}

/**
 * Locates the block again since the snapshot position may be stale. `done` runs once the change is in the
 * note, which is later than this returns when a database is deleted or copied with its block.
 */
export function runBlockVerb(
  view: EditorView,
  registry: BlockRegistry,
  target: { pos: number; sid: string },
  verb: BlockMenuVerb,
  done?: () => void,
): boolean {
  return dispatchBlockChange(
    view,
    (state, copies) => {
      const loc = locateBlock(state, registry, target.pos, target.sid);
      return loc && verb.build(state, loc, copies);
    },
    () => {
      view.focus();
      done?.();
    },
  );
}

/** The work is not awaited since nothing the menu does afterwards depends on it. */
export function runBlockAction(
  view: EditorView,
  registry: BlockRegistry,
  target: { pos: number; sid: string },
  action: BlockMenuAction,
): boolean {
  const loc = locateBlock(view.state, registry, target.pos, target.sid);
  if (!loc) return false;
  void action.run(view, loc);
  return true;
}

/** The layer resolves its own block and opens after the menu closes. */
export function runBlockRequest(target: { pos: number; sid: string }, entry: BlockMenuRequest): void {
  switch (entry.request) {
    case 'calloutIcon':
      openCalloutIcon(target);
      return;
  }
}
