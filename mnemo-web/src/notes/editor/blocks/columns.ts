import type { AnyBlockModule, InvariantContribution } from '../registry/types';
import type { BlockType } from '../../model/types';
import { blockChildrenOf, defineBlock, lineOf, type BlockDeps } from './shared';
import { containmentInvariant } from './containment';
import { insertTwoColumn } from './slash-insert';
import { twoColumnView } from './two-column-view';

// Runs after containment which can empty a cell and before the heading-bold pass.
const columnNeverEmpty: InvariantContribution = {
  id: 'column.neverEmpty',
  order: 10,
  apply(ctx) {
    const { tr } = ctx;
    const { paragraph, line } = ctx.state.schema.nodes;
    if (!paragraph || !line) return null;

    let touched = false;
    for (const range of ctx.changedRanges) {
      const from = Math.max(0, range.from);
      const to = Math.min(ctx.state.doc.content.size, range.to);
      if (from > to) continue;
      ctx.state.doc.nodesBetween(from, to, (node, pos) => {
        if (node.type.name !== 'columnGroup') return true;
        // Mapped through the transaction so earlier repairs do not shift it. Read from the transaction since an earlier invariant may have emptied it.
        const at = tr.mapping.map(pos);
        const cell = tr.doc.nodeAt(at);
        if (!cell || cell.type.name !== 'columnGroup') return false;
        if (blockChildrenOf(cell).length > 0) return true;
        const cellLine = lineOf(cell);
        if (!cellLine) return false;
        tr.insert(at + 1 + cellLine.nodeSize, paragraph.create(null, line.create()));
        touched = true;
        return false;
      });
    }
    return touched ? tr : null;
  },
};

// Mirrors the desktop display rule. The stored ratio stays raw.
export function displaySplitRatio(raw: number): number {
  if (!Number.isFinite(raw) || raw <= 0 || raw >= 1) return 0.5;
  return Math.min(0.9, Math.max(0.1, raw));
}

export function twoColumnBlock(deps: BlockDeps): AnyBlockModule {
  return defineBlock<{ splitRatio: number }>(
    {
      nodeName: 'twoColumn',
      wireTypes: ['TwoColumn'],
      // The content expression enforces exactly two cells since C# readers index them by position.
      content: 'line columnGroup columnGroup',
      attrs: { splitRatio: { default: 0.5 } },
      nodeOptions: {
        isolating: true,
        parseDOM: [
          {
            tag: 'div[data-two-column]',
            getAttrs: (n) => ({
              splitRatio: Number((n as HTMLElement).getAttribute('data-split')) || 0.5,
            }),
          },
        ],
        toDOM: (node) => [
          'div',
          {
            'data-two-column': '',
            'data-split': String(node.attrs.splitRatio),
            // Kept apart from data-split because that attribute must stay raw for the parser.
            style: `--notes-split:${displaySplitRatio(Number(node.attrs.splitRatio))}`,
          },
          0,
        ],
      },
      attrsFrom: (block) => ({
        splitRatio: block.payload.kind === 'twoColumn' ? block.payload.splitRatio : 0.5,
      }),
      wireFrom: (node) => {
        // A stored 0 is valid and must not fall back to the default.
        const raw = Number(node.attrs.splitRatio);
        return {
          type: 'TwoColumn' as BlockType,
          payload: {
            kind: 'twoColumn' as const,
            splitRatio: Number.isFinite(raw) ? raw : 0.5,
          },
        };
      },
      toMarkdown: (node, ctx) => ctx.serializeChildren(node),
      realizedView: twoColumnView,
      estimate: (node, ctx) => {
        let tallest = 0;
        for (const child of blockChildrenOf(node)) {
          tallest = Math.max(tallest, ctx.estimateChild(child));
        }
        return tallest;
      },
      slash: [
        {
          label: 'TwoColumn',
          description: 'TwoColumnDescription',
          icon: 'notes/two-column',
          group: 'insert',
          insert: insertTwoColumn,
        },
      ],
    },
    deps,
  );
}

export function columnGroupBlock(deps: BlockDeps): AnyBlockModule {
  return defineBlock(
    {
      nodeName: 'columnGroup',
      wireTypes: ['ColumnGroup'],
      // The schema allows an empty cell so the invariant below refills it.
      nodeOptions: {
        isolating: true,
        parseDOM: [{ tag: 'div[data-column]' }],
        toDOM: () => ['div', { 'data-column': '' }, 0],
      },
      attrsFrom: () => ({}),
      wireFrom: () => ({ type: 'ColumnGroup' as BlockType, payload: { kind: 'empty' as const } }),
      toMarkdown: (node, ctx) => ctx.serializeChildren(node),
      invariants: [containmentInvariant('columnGroup'), columnNeverEmpty],
    },
    deps,
  );
}
