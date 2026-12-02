import type { Block, BlockPayload, BlockType } from '../../model/types';
import { plainSpan } from '../../model/spans';

const payloadKindFor = {
  Text: 'empty',
  Heading1: 'empty',
  Heading2: 'empty',
  Heading3: 'empty',
  Heading4: 'empty',
  BulletList: 'empty',
  NumberedList: 'empty',
  Checklist: 'checklist',
  Quote: 'empty',
  Code: 'code',
  Divider: 'empty',
  Image: 'image',
  ColumnGroup: 'empty',
  TwoColumn: 'twoColumn',
  Equation: 'equation',
  Page: 'page',
  Sketch: 'sketch',
  Callout: 'callout',
  Table: 'table',
  TableRow: 'empty',
  TableCell: 'tableCell',
  Database: 'database',
} satisfies Record<BlockType, BlockPayload['kind']>;

export interface NormalizeIssue {
  readonly path: readonly number[];
  readonly blockId: string;
  readonly code:
    | 'two-column-arity'
    | 'two-column-cell-type'
    | 'unknown-type'
    | 'payload-type-mismatch';
  readonly detail: string;
}

export interface NormalizeResult {
  readonly blocks: readonly Block[];
  readonly issues: readonly NormalizeIssue[];
}

// It fixes only unambiguous shapes. Anything else is reported so the note is quarantined.
export function normalizeBlocks(blocks: readonly Block[]): NormalizeResult {
  const issues: NormalizeIssue[] = [];
  const normalized = blocks.map((block, index) => normalizeBlock(block, [index], issues));
  return { blocks: releaseChildren(normalized), issues };
}

/**
 * A database block holds no children, because the view cannot show them. The stored format allows
 * children on any block, so a stored Database could carry them from an import, a tool commit or a
 * merge. They stay as the siblings that follow it, in order, so the note opens and nothing is dropped.
 */
function releaseChildren(blocks: Block[]): Block[] {
  return blocks.flatMap((block) =>
    block.type === 'Database' && block.children !== null && block.children.length > 0
      ? [{ ...block, children: null }, ...block.children]
      : [block],
  );
}

function normalizeBlock(
  block: Block,
  path: readonly number[],
  issues: NormalizeIssue[],
): Block {
  const children = block.children
    ? releaseChildren(block.children.map((child, index) => normalizeBlock(child, [...path, index], issues)))
    : undefined;

  // The schema cannot hold a payload that disagrees with its type. It is reported instead.
  // empty is the no-payload value so it is never a mismatch.
  const expected = payloadKindFor[block.type];
  if (block.payload.kind !== 'empty' && block.payload.kind !== expected) {
    issues.push({
      path,
      blockId: block.id,
      code: 'payload-type-mismatch',
      detail: `${block.type} carries a ${block.payload.kind} payload, expected ${expected} or empty`,
    });
  }

  if (block.type === 'TwoColumn') {
    // C# readers index Children[0] and Children[1] directly.
    const cells = children ?? [];
    if (cells.length !== 2) {
      issues.push({
        path,
        blockId: block.id,
        code: 'two-column-arity',
        detail: `expected exactly 2 columns, found ${String(cells.length)}`,
      });
    } else {
      for (const cell of cells) {
        if (cell.type !== 'ColumnGroup') {
          issues.push({
            path,
            blockId: block.id,
            code: 'two-column-cell-type',
            detail: `column cell is ${cell.type}, expected ColumnGroup`,
          });
        }
      }
    }
  }

  return {
    ...block,
    spans: block.spans.length > 0 ? block.spans : [plainSpan('')],
    children: seedTableChildren(block.type, children) ?? children ?? null,
  };
}

// Nothing on either side of the wire indexes a table by position.
function seedTableChildren(type: BlockType, children: Block[] | undefined): Block[] | null {
  if (type === 'Table' && (children === undefined || children.length === 0)) {
    return [emptyWireBlock('TableRow', [emptyWireBlock('TableCell')])];
  }
  if (type === 'TableRow' && (children === undefined || children.length === 0)) {
    return [emptyWireBlock('TableCell')];
  }
  return null;
}

// The server assigns sids so a local one would be ambiguous.
function emptyWireBlock(type: BlockType, children?: Block[]): Block {
  return {
    id: crypto.randomUUID(),
    sid: '',
    type,
    spans: [plainSpan('')],
    payload: type === 'TableCell' ? { kind: 'tableCell', fill: '' } : { kind: 'empty' },
    meta: {},
    order: 0,
    children: children ?? null,
  };
}
