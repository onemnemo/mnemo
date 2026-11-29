/** Rows own their cells so reordering a row is a splice. */

import type { Node as PMNode } from 'prosemirror-model';
import type { AnyBlockModule, InvariantContribution, MdContext } from '../registry/types';
import { hardBreaksToTags } from '../../model/hard-break';
import type { BlockType } from '../../model/types';
import { blockChildrenOf, defineBlock, lineText, metrics, type BlockDeps } from './shared';
import { containmentInvariant } from './containment';
import { insertTable } from './slash-insert';
import { columnWidths, headerColumnsOf, headerRowsOf, squareUp, TABLE_COL_W } from '../table/model';
import { tableView } from '../table/table-view';

const ROW_HEIGHT = 34;

/** Views index cells by column so a ragged table must be repaired. */
const tableRectangular: InvariantContribution = {
  id: 'table.rectangular',
  // Runs early so later passes see a settled shape.
  order: 12,
  apply(ctx) {
    const { tr } = ctx;
    let touched = false;
    for (const range of ctx.changedRanges) {
      const from = Math.max(0, range.from);
      const to = Math.min(ctx.state.doc.content.size, range.to);
      if (from > to) continue;
      ctx.state.doc.nodesBetween(from, to, (node, pos) => {
        if (node.type.name !== 'table') return true;
        // Read as the table stands since the containment rule may have removed a node from a cell.
        const at = tr.mapping.map(pos);
        const live = tr.doc.nodeAt(at);
        if (!live || live.type.name !== 'table') return false;
        const repaired = squareUp(live);
        if (repaired) {
          tr.replaceWith(at, at + live.nodeSize, repaired);
          touched = true;
        }
        // Commands do not make nested tables and descending would repair one with the outer mapping.
        return false;
      });
    }
    return touched ? tr : null;
  },
};

/** Markdown allows one header row so the delimiter always goes under the first row. Fills and widths are not written. */
function tableMarkdown(node: PMNode, ctx: MdContext): string {
  const rows = blockChildrenOf(node);
  if (rows.length === 0) return '';
  const width = rows.reduce((widest, row) => Math.max(widest, blockChildrenOf(row).length), 0);
  if (width === 0) return '';

  const lines = rows.map((row) => {
    const cells = blockChildrenOf(row);
    const texts = Array.from({ length: width }, (_unused, index) => {
      const cell = cells[index];
      if (!cell) return '';
      const line = cell.firstChild;
      // An odd run of backslashes before a pipe means it is already escaped.
      return hardBreaksToTags(line ? ctx.serializeInline(line) : '')
        .replace(/(\\*)\|/g, (match, run: string) => (run.length % 2 === 1 ? match : `${run}\\|`))
        .trim();
    });
    return `| ${texts.join(' | ')} |`;
  });

  const delimiter = `| ${Array.from({ length: width }, () => '---').join(' | ')} |`;
  return `${[lines[0], delimiter, ...lines.slice(1)].join('\n')}\n`;
}

export function tableBlock(deps: BlockDeps): AnyBlockModule {
  return defineBlock<{
    columnWidths: number[];
    headerRows: boolean[];
    headerColumns: boolean[];
    fullWidth: boolean;
  }>(
    {
      nodeName: 'table',
      wireTypes: ['Table'],
      content: 'line tableRow+',
      attrs: {
        columnWidths: { default: [] as number[] },
        headerRows: { default: [] as boolean[] },
        headerColumns: { default: [] as boolean[] },
        fullWidth: { default: false },
      },
      nodeOptions: {
        isolating: true,
        parseDOM: [{ tag: 'div[data-table]' }],
        toDOM: () => ['div', { 'data-table': '' }, 0],
      },
      attrsFrom: (block) => ({
        columnWidths: block.payload.kind === 'table' ? block.payload.columnWidths : [],
        headerRows: block.payload.kind === 'table' ? block.payload.headerRows : [],
        headerColumns: block.payload.kind === 'table' ? block.payload.headerColumns : [],
        fullWidth: block.payload.kind === 'table' && block.payload.fullWidth,
      }),
      wireFrom: (node) => ({
        type: 'Table' as BlockType,
        // Read through the reconcilers since stored widths and flags can disagree with the real shape.
        payload: {
          kind: 'table' as const,
          columnWidths: columnWidths(node),
          headerRows: headerRowsOf(node),
          headerColumns: headerColumnsOf(node),
          fullWidth: node.attrs.fullWidth === true,
        },
      }),
      toMarkdown: tableMarkdown,
      realizedView: tableView,
      // A wrapping cell corrects the estimate on realization.
      estimate: (node) => blockChildrenOf(node).length * ROW_HEIGHT + metrics.blockPaddingY * 2,
      invariants: [tableRectangular],
      slash: [
        {
          label: 'Table',
          description: 'TableDescription',
          icon: 'notes/table',
          group: 'insert',
          insert: insertTable,
        },
      ],
    },
    deps,
  );
}

export function tableRowBlock(deps: BlockDeps): AnyBlockModule {
  return defineBlock(
    {
      nodeName: 'tableRow',
      wireTypes: ['TableRow'],
      content: 'line tableCell+',
      nodeOptions: {
        isolating: true,
        parseDOM: [{ tag: 'div[data-table-row]' }],
        toDOM: () => ['div', { 'data-table-row': '' }, 0],
      },
      attrsFrom: () => ({}),
      wireFrom: () => ({ type: 'TableRow' as BlockType, payload: { kind: 'empty' as const } }),
      // The table writes the whole grid. A row alone writes nothing.
      toMarkdown: () => '',
      invariants: [containmentInvariant('tableRow')],
    },
    deps,
  );
}

export function tableCellBlock(deps: BlockDeps): AnyBlockModule {
  return defineBlock<{ fill: string }>(
    {
      nodeName: 'tableCell',
      wireTypes: ['TableCell'],
      attrs: { fill: { default: '' } },
      nodeOptions: {
        isolating: true,
        parseDOM: [
          {
            tag: 'div[data-table-cell]',
            getAttrs: (n) => ({ fill: (n as HTMLElement).getAttribute('data-fill') ?? '' }),
          },
        ],
        toDOM: (node) => [
          'div',
          { 'data-table-cell': '', 'data-fill': String(node.attrs.fill ?? '') },
          0,
        ],
      },
      attrsFrom: (block) => ({
        fill: block.payload.kind === 'tableCell' ? block.payload.fill : '',
      }),
      wireFrom: (node) => ({
        type: 'TableCell' as BlockType,
        payload: { kind: 'tableCell' as const, fill: String(node.attrs.fill ?? '') },
      }),
      // The table writes the grid. A cell alone is just its text.
      toMarkdown: (_node, _ctx, inline) => inline,
      invariants: [containmentInvariant('tableCell')],
      estimate: (node) =>
        Math.max(
          ROW_HEIGHT,
          Math.ceil(lineText(node).length / Math.max(1, TABLE_COL_W / metrics.bodyCharWidth)) *
            metrics.bodyLineHeight,
        ),
    },
    deps,
  );
}
