import type { Fragment, Node as PMNode } from 'prosemirror-model';

import type { BlockRegistry } from '../registry/build';
import type { MdContext } from '../registry/types';
import type { InlineMapper } from './inline';
import { escapeMarkdownText, serializeInlineMarkdown } from '../../model/markdown-serialize';
import type { BlockType } from '../../model/types';
import { listStartOf, storedListStart } from '../blocks/list-start';
import { isListItem } from '../blocks/shared';

const LIST_TYPES: ReadonlySet<BlockType> = new Set<BlockType>(['BulletList', 'NumberedList', 'Checklist']);
const COLUMN_TYPES: ReadonlySet<BlockType> = new Set<BlockType>(['TwoColumn', 'ColumnGroup']);

interface Numbered {
  readonly number: number;
  // CommonMark lets only 1 interrupt a paragraph so a run past 1 needs a blank line above.
  readonly opensPastOne: boolean;
  readonly splits: boolean;
}

// The CommonMark way to end a list so the items after it start one of their own.
const RUN_BREAK = '<!-- -->\n\n';

function listCounter(listDepth: number, splitAtStarts: boolean): (node: PMNode, numbered: boolean) => Numbered {
  let next: number | null = null;
  return (node, numbered) => {
    if (!numbered) {
      next = null;
      return { number: 1, opensPastOne: false, splits: false };
    }
    const stored = storedListStart(node.attrs.meta);
    const splits = next !== null && splitAtStarts && stored !== null && stored !== next;
    if (next !== null && !splits) return { number: next++, opensPastOne: false, splits };
    const start = listStartOf(node.attrs.meta, listDepth);
    next = start + 1;
    return { number: start, opensPastOne: start !== 1, splits };
  };
}

export interface MarkdownSerializer {
  document(doc: PMNode): string;
  fragment(fragment: Fragment): string;
}

export interface MarkdownSerializerOptions {
  /** A file uses &nbsp; so an empty paragraph reads back. */
  readonly emptyParagraph?: 'nbsp' | 'blank';
  /** A copy stores the shown number on each picked item and a document only on a run's first item. */
  readonly splitRunsAtStarts?: boolean;
}

export function createMarkdownSerializer(
  registry: BlockRegistry,
  inline: InlineMapper,
  options: MarkdownSerializerOptions = {},
): MarkdownSerializer {
  const emptyParagraph = options.emptyParagraph ?? 'nbsp';
  const splitAtStarts = options.splitRunsAtStarts ?? false;

  function serializeInline(line: PMNode): string {
    return serializeInlineMarkdown(inline.fromInline(line));
  }

  function contextAt(depth: number, listDepth: number, listNumber: number): MdContext {
    return {
      depth,
      serializeChildren: (node) => serializeFragment(node.content, depth + 1, isListItem(node) ? listDepth + 1 : listDepth),
      serializeInline,
      escapeText: escapeMarkdownText,
      emptyParagraph,
      listNumber,
    };
  }

  function isNumbered(wireTypes: readonly BlockType[]): boolean {
    return wireTypes.includes('NumberedList');
  }

  function serializeFragment(fragment: Fragment, depth: number, listDepth: number): string {
    let out = '';
    const count = listCounter(listDepth, splitAtStarts);
    fragment.forEach((child) => {
      const module = registry.byNodeName.get(child.type.name);
      // line and codeLine children are inline content so they have no module here.
      if (!module) return;
      const { number, opensPastOne, splits } = count(child, isNumbered(module.wireTypes));
      if (opensPastOne || splits) out += '\n';
      if (splits) out += RUN_BREAK;
      out += module.serialize.toMarkdown(child, contextAt(depth, listDepth, number));
    });
    return out;
  }

  // Columns have no markdown form. They flatten into the run with the left cell first.
  function flatten(fragment: Fragment, into: PMNode[]): PMNode[] {
    fragment.forEach((child) => {
      const module = registry.byNodeName.get(child.type.name);
      if (!module) return;
      if (module.wireTypes.some((type) => COLUMN_TYPES.has(type))) flatten(child.content, into);
      else into.push(child);
    });
    return into;
  }

  function serializeBlocks(fragment: Fragment): string {
    let out = '';
    let previousIsItem: boolean | null = null;
    const count = listCounter(0, splitAtStarts);
    for (const node of flatten(fragment, [])) {
      const module = registry.byNodeName.get(node.type.name)!;
      const { number, opensPastOne, splits } = count(node, isNumbered(module.wireTypes));
      const text = module.serialize.toMarkdown(node, contextAt(0, 0, number));
      if (text === '') continue;
      const isItem = module.wireTypes.some((type) => LIST_TYPES.has(type));
      if (previousIsItem !== null && (!(previousIsItem && isItem) || opensPastOne || splits)) out += '\n';
      if (splits) out += RUN_BREAK;
      out += text;
      previousIsItem = isItem;
    }
    // A block ending in a soft break keeps its hard break or a lone backslash reads as literal.
    return out.replace(/\n$/, '');
  }

  return {
    document: (doc) => serializeBlocks(doc.content),
    fragment: (fragment) => serializeBlocks(fragment),
  };
}
