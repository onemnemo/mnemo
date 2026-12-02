// Conversions keep the block's id, sid, order and meta. The AI quotes sids back.

import type { Node as PMNode } from 'prosemirror-model';
import { TextSelection, type Transaction } from 'prosemirror-state';
import {
  blockContext,
  convertBlockType,
  isContentVisuallyEmpty,
  landCaretAfterConversion,
  type BlockContext,
} from '../commands/structure';
import type { EditorServices, SlashContribution } from '../registry/types';
import { createTable } from '../table/model';
import { containerBlockNames, createTwoColumn } from './shared';

function placeBlock(tr: Transaction, ctx: BlockContext, fresh: PMNode, replace: () => void): number {
  if (isContentVisuallyEmpty(ctx.line.content)) {
    replace();
    return ctx.blockPos;
  }
  const after = ctx.blockPos + ctx.block.nodeSize;
  tr.insert(after, fresh);
  return after;
}

/** Retyping a table cell would corrupt its row. blockContext resolves to the cell itself. */
function isTableScenery(block: PMNode): boolean {
  return containerBlockNames.has(block.type.name) || block.type.name === 'tableCell';
}

/**
 * A card stores only an id so the note must exist before the card is written.
 * Table cells are refused before create runs so no note is left unreferenced.
 */
export const insertPageBlock: SlashContribution['insert'] = async (state, dispatch, context) => {
  const create = context?.services.notes?.createChild;
  if (!create || !context) return;
  const ctx = blockContext(state);
  if (!ctx || isTableScenery(ctx.block)) return;

  let referenceNoteId: string;
  try {
    referenceNoteId = await create();
  } catch {
    // With no note there is nothing to point at so nothing is inserted.
    return;
  }

  insertAtomicBlock('page', { referenceNoteId })(context.currentState(), dispatch);
};

function insertAfterCreate(
  creator: (services: EditorServices) => (() => Promise<string>) | undefined,
  nodeName: string,
  attrName: string,
): SlashContribution['insert'] {
  return async (state, dispatch, context) => {
    if (!context) return;
    const create = creator(context.services);
    if (!create) return;
    const ctx = blockContext(state);
    if (!ctx || isTableScenery(ctx.block)) return;

    let id: string;
    try {
      id = await create();
    } catch {
      return;
    }

    const live = context.currentState();
    const liveCtx = blockContext(live);
    if (!liveCtx || isTableScenery(liveCtx.block)) return;
    insertAtomicBlock(nodeName, { [attrName]: id })(live, dispatch);
  };
}

/** The inline database row: a database held by this note, drawn where the block lands. */
export const insertDatabaseInline = insertAfterCreate(
  (services) => services.databaseCreation?.createInline,
  'database',
  'databaseId',
);

/** The database page row: a new note under this one that is a database, with a page block pointing at it. */
export const insertDatabasePage = insertAfterCreate(
  (services) => services.databaseCreation?.createPage,
  'page',
  'referenceNoteId',
);

/**
 * Refused inside a split or a table cell since the menu only makes top-level splits.
 * nativeTwoColumn marks a menu-made split so a drag out does not dissolve it.
 */
export const insertTwoColumn: SlashContribution['insert'] = (state, dispatch) => {
  const ctx = blockContext(state);
  if (!ctx || isTableScenery(ctx.block)) return;
  const { $from } = state.selection;
  for (let depth = $from.depth; depth >= 0; depth--) {
    if ($from.node(depth).type.name === 'twoColumn') return;
  }
  const { twoColumn, columnGroup, paragraph, line } = state.schema.nodes;
  if (!twoColumn || !columnGroup || !paragraph || !line) return;

  const tr = state.tr;
  const pos = placeBlock(tr, ctx, createTwoColumn(state.schema, {}, {}, { nativeTwoColumn: true }), () => {
    const { id, sid, order, meta } = ctx.block.attrs;
    tr.replaceWith(
      ctx.blockPos,
      ctx.blockPos + ctx.block.nodeSize,
      createTwoColumn(state.schema, {}, { id, sid, order }, {
        ...(meta as Record<string, unknown> | null),
        nativeTwoColumn: true,
      }),
    );
  });
  const emptyLine = line.create().nodeSize;
  const caret = pos + 1 + emptyLine + 1 + emptyLine + 2;
  tr.setSelection(TextSelection.create(tr.doc, caret));
  dispatch(tr.scrollIntoView());
};

/**
 * Refused inside a table because the chrome cannot point at one. Imported tables still render.
 */
export const insertTable: SlashContribution['insert'] = (state, dispatch) => {
  const ctx = blockContext(state);
  if (!ctx || isTableScenery(ctx.block)) return;
  const { $from } = state.selection;
  for (let depth = $from.depth; depth >= 0; depth--) {
    if ($from.node(depth).type.name === 'table') return;
  }
  if (!state.schema.nodes.table) return;

  const fresh = createTable(state.schema);
  const tr = state.tr;
  const pos = placeBlock(tr, ctx, fresh, () => {
    const { id, sid, order, meta } = ctx.block.attrs;
    const table = fresh.type.create({ ...fresh.attrs, id, sid, order, meta }, fresh.content);
    tr.replaceWith(ctx.blockPos, ctx.blockPos + ctx.block.nodeSize, table);
  });
  const emptyLine = state.schema.nodes.line.create().nodeSize;
  tr.setSelection(TextSelection.create(tr.doc, pos + 1 + emptyLine + 1 + emptyLine + 2));
  dispatch(tr.scrollIntoView());
};

/** A source line strips marks but keeps every character. */
export function convertHere(
  nodeName: string,
  attrs?: Record<string, unknown>,
): SlashContribution['insert'] {
  return (state, dispatch) => {
    const ctx = blockContext(state);
    if (!ctx || isTableScenery(ctx.block)) return;
    const target = state.schema.nodes[nodeName];
    if (!target) return;

    const tr = state.tr;
    convertBlockType(tr, ctx.blockPos, ctx.block, target, { attrs });
    // Two positions clear the block and line boundaries.
    tr.setSelection(TextSelection.create(tr.doc, ctx.blockPos + 2 + ctx.offset));
    dispatch(tr.scrollIntoView());
  };
}

/**
 * The caret moves into the block below since a caret-less line has no DOM to sit at.
 * The document never ends on a block the caret cannot leave.
 */
export function insertAtomicBlock(
  nodeName: string,
  attrs?: Record<string, unknown>,
): SlashContribution['insert'] {
  return (state, dispatch) => {
    const ctx = blockContext(state);
    if (!ctx || isTableScenery(ctx.block)) return;
    const target = state.schema.nodes[nodeName];
    if (!target) return;

    const tr = state.tr;
    const fresh = target.create(attrs ?? null, state.schema.nodes.line.create());
    const pos = placeBlock(tr, ctx, fresh, () => {
      convertBlockType(tr, ctx.blockPos, ctx.block, target, { attrs, content: 'clear' });
    });
    // Places the caret as the whole-line shortcuts do.
    landCaretAfterConversion(tr, pos);
    dispatch(tr.scrollIntoView());
  };
}
