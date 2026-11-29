// Heading1 to Heading4 share one node so a level change keeps the block's sid.

import type { Node as PMNode } from 'prosemirror-model';
import type { AnyBlockModule, MdContext } from '../registry/types';
import type { BlockType } from '../../model/types';
import { defineBlock, lineOf, metrics, wrappedHeight, type BlockDeps } from './shared';
import type { InvariantContribution } from '../registry/types';
import { markdownShortcutTriggers } from '../commands/markdown-shortcuts';
import { convertHere } from './slash-insert';

const emptyPayload = () => ({ type: 'Text' as BlockType, payload: { kind: 'empty' as const } });

const EMPTY_PARAGRAPH = '&nbsp;';

/** A blank line would end the block so an empty paragraph is written as `&nbsp;`. */
function paragraphMarkdown(inline: string, ctx: MdContext): string {
  const trimmed = inline.trim();
  if (trimmed === '') return ctx.emptyParagraph === 'blank' ? inline : EMPTY_PARAGRAPH;
  return trimmed === EMPTY_PARAGRAPH ? inline.replace(EMPTY_PARAGRAPH, `\\${EMPTY_PARAGRAPH}`) : inline;
}

export function paragraphBlock(deps: BlockDeps): AnyBlockModule {
  return defineBlock(
    {
      nodeName: 'paragraph',
      wireTypes: ['Text'],
      nodeOptions: { parseDOM: [{ tag: 'p' }], toDOM: () => ['p', 0] },
      attrsFrom: () => ({}),
      wireFrom: emptyPayload,
      toMarkdown: (_node, ctx, inline) => `${paragraphMarkdown(inline, ctx)}\n`,
      // Markdown shortcuts all start from a paragraph so they are registered here.
      inputTriggers: markdownShortcutTriggers(),
      slash: [
        {
          label: 'Text',
          description: 'TextDescription',
          icon: 'notes/text',
          group: 'text',
          insert: convertHere('paragraph'),
        },
      ],
    },
    deps,
  );
}

export function quoteBlock(deps: BlockDeps): AnyBlockModule {
  return defineBlock(
    {
      nodeName: 'quote',
      wireTypes: ['Quote'],
      // Flat and not a wrapping blockquote because the wire format cannot express nested quotes.
      nodeOptions: { parseDOM: [{ tag: 'blockquote' }], toDOM: () => ['blockquote', 0] },
      // Matches the desktop QuoteEnterBehavior.
      softWrapEnter: true,
      attrsFrom: () => ({}),
      wireFrom: () => ({ type: 'Quote' as BlockType, payload: { kind: 'empty' as const } }),
      // Each line needs its own marker. Otherwise the tail re-imports as paragraphs.
      toMarkdown: (_node, _ctx, inline) => `> ${inline.replace(/\n/g, '\n> ')}\n`,
      slash: [
        {
          label: 'Quote',
          description: 'QuoteDescription',
          icon: 'notes/quote',
          // The desktop's quote marker is never accepted here.
          hint: '>',
          group: 'text',
          insert: convertHere('quote'),
        },
      ],
    },
    deps,
  );
}

const headingTypes: readonly BlockType[] = ['Heading1', 'Heading2', 'Heading3', 'Heading4'];

function headingTypeOf(node: PMNode): BlockType {
  return headingTypes[Number(node.attrs.level) - 1] ?? 'Heading1';
}

/** Removing bold when a block leaves a heading is the conversion command's job. */
const forceHeadingBold: InvariantContribution = {
  id: 'heading.forceBold',
  // Runs after the structural invariants so the mark lands on final positions.
  order: 20,
  apply(ctx) {
    const strong = ctx.state.schema.marks.strong;
    if (!strong) return null;
    const { tr } = ctx;
    let touched = false;
    for (const range of ctx.changedRanges) {
      const from = Math.max(0, range.from);
      const to = Math.min(ctx.state.doc.content.size, range.to);
      if (from > to) continue;
      ctx.state.doc.nodesBetween(from, to, (node, pos) => {
        if (node.type.name !== 'heading') return true;
        const line = lineOf(node);
        if (!line || line.content.size === 0) return false;
        // Mapped through the transaction since an earlier invariant may have moved the document.
        const start = tr.mapping.map(pos + 2);
        const end = tr.mapping.map(pos + 2 + line.content.size);
        if (end > start) {
          tr.addMark(start, end, strong.create());
          touched = true;
        }
        return false;
      });
    }
    return touched ? tr : null;
  },
};

export function headingBlock(deps: BlockDeps): AnyBlockModule {
  return defineBlock<{ level: number }>(
    {
      nodeName: 'heading',
      wireTypes: headingTypes,
      attrs: { level: { default: 1 } },
      // Stops a toggle command removing bold. The invariant would only put it back.
      forcedMarks: ['strong'],
      nodeOptions: {
        defining: true,
        parseDOM: [1, 2, 3, 4].map((level) => ({ tag: `h${String(level)}`, attrs: { level } })),
        toDOM: (node) => [`h${String(node.attrs.level)}`, 0],
      },
      attrsFrom: (block) => {
        const level = headingTypes.indexOf(block.type) + 1;
        return { level: level > 0 ? level : 1 };
      },
      wireFrom: (node) => ({ type: headingTypeOf(node), payload: { kind: 'empty' as const } }),
      wireTypeFrom: headingTypeOf,
      toMarkdown: (node, _ctx, inline) =>
        `${'#'.repeat(Number(node.attrs.level) || 1)} ${inline}\n`,
      estimate: (node: PMNode, ctx, text) => {
        const level = Math.min(4, Math.max(1, Number(node.attrs.level) || 1));
        return wrappedHeight(
          text,
          ctx.availableWidth,
          metrics.headingLineHeight[level],
          metrics.headingCharWidth[level],
        );
      },
      invariants: [forceHeadingBold],
      slash: [1, 2, 3, 4].map((level) => ({
        label: `Heading${String(level)}`,
        description: `Heading${String(level)}Description`,
        icon: `notes/heading-${String(level)}`,
        hint: '#'.repeat(level),
        group: 'text' as const,
        insert: convertHere('heading', { level }),
      })),
    },
    deps,
  );
}
