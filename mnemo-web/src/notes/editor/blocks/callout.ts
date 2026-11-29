import type { AnyBlockModule } from '../registry/types';
import type { BlockType } from '../../model/types';
import { calloutView } from './callout-view';
import { defineBlock, type BlockDeps } from './shared';
import { convertHere } from './slash-insert';

// Matches the C# default so a callout with no glyph is expressible.
const defaultTone = 'note';
const noteEmoji = '💡';
const warnEmoji = '⚠️';

interface CalloutAttrs extends Record<string, unknown> {
  emoji: string;
  tone: string;
}

export function calloutBlock(deps: BlockDeps): AnyBlockModule {
  return defineBlock<CalloutAttrs>(
    {
      nodeName: 'callout',
      wireTypes: ['Callout'],
      attrs: { emoji: { default: noteEmoji }, tone: { default: defaultTone } },
      nodeOptions: {
        parseDOM: [
          {
            tag: 'aside[data-callout]',
            getAttrs: (n) => ({
              emoji: (n as HTMLElement).getAttribute('data-callout-emoji') ?? '',
              tone: (n as HTMLElement).getAttribute('data-callout-tone') || defaultTone,
            }),
          },
        ],
        toDOM: (node) => [
          'aside',
          {
            'data-callout': '',
            'data-callout-tone': String(node.attrs.tone ?? defaultTone),
            'data-callout-emoji': String(node.attrs.emoji ?? ''),
          },
          0,
        ],
      },
      softWrapEnter: true,
      attrsFrom: (block) => ({
        emoji: block.payload.kind === 'callout' ? block.payload.emoji : noteEmoji,
        tone: block.payload.kind === 'callout' ? block.payload.tone : defaultTone,
      }),
      wireFrom: (node) => ({
        type: 'Callout' as BlockType,
        payload: {
          kind: 'callout' as const,
          emoji: String(node.attrs.emoji ?? ''),
          tone: String(node.attrs.tone ?? defaultTone) || defaultTone,
        },
      }),
      realizedView: calloutView,
      // Continuation lines need their own `> ` or a multi-line callout re-imports as loose paragraphs.
      toMarkdown: (node, _ctx, inline) => {
        const tone = String(node.attrs.tone ?? defaultTone).trim() || defaultTone;
        const emoji = String(node.attrs.emoji ?? '').trim();
        const head = `> [!${tone}${emoji.length > 0 ? ` ${emoji}` : ''}]`;
        return inline.length > 0 ? `${head} ${inline.replace(/\n/g, '\n> ')}\n` : `${head}\n`;
      },
      // Two rows on one node. A tone can only be chosen at insert time.
      slash: [
        {
          label: 'Callout',
          description: 'CalloutDescription',
          icon: 'notes/callout',
          keywords: ['note', 'info', 'aside'],
          group: 'text',
          insert: convertHere('callout', { emoji: noteEmoji, tone: defaultTone }),
        },
        {
          label: 'CalloutWarning',
          description: 'CalloutWarningDescription',
          icon: 'common/triangle-alert',
          keywords: ['warning', 'caution', 'alert'],
          group: 'text',
          insert: convertHere('callout', { emoji: warnEmoji, tone: 'warn' }),
        },
      ],
    },
    deps,
  );
}
