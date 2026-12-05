// Both use `codeLine` which forbids marks so a URL in a sketch is not link styled.

import type { AiSegment, AnyBlockModule } from '../registry/types';
import { isAtomSpan, type Block, type BlockType, type InlineSpan } from '../../model/types';
import { formatCodeFenceInfo } from '../../model/code-fence-info';
import { plainSpan } from '../../model/spans';
import { defineBlock, lineText, metrics, type BlockDeps } from './shared';
import { convertHere } from './slash-insert';
import { codeBlockView, CODE_FOLD_AT } from '../code/code-block-view';

function sourceSpans(source: string, spans: readonly InlineSpan[]): readonly InlineSpan[] {
  if (source.length === 0) return spans;
  // Older builds saved an atom in a code line only in the spans, with the source holding the text around it.
  if (spans.some(isAtomSpan) && textOf(spans) === source) return spans;
  return [plainSpan(source)];
}

function textOf(spans: readonly InlineSpan[]): string {
  let text = '';
  for (const span of spans) if (span.kind === 'text') text += span.text;
  return text;
}

export function codeBlock(deps: BlockDeps): AnyBlockModule {
  return defineBlock<{ language: string; wrap: boolean; numbers: boolean; caption: string }>(
    {
      nodeName: 'codeBlock',
      wireTypes: ['Code'],
      lineKind: 'codeLine',
      attrs: {
        language: { default: 'csharp' },
        // Kept on the node so undo and autosave include them.
        wrap: { default: false },
        numbers: { default: false },
        caption: { default: '' },
      },
      nodeOptions: {
        // `defining` keeps the block when its content is replaced. A paste then does not turn it into a paragraph.
        defining: true,
        parseDOM: [
          {
            tag: 'pre',
            preserveWhitespace: 'full',
            getAttrs: (n) => ({
              language: (n as HTMLElement).getAttribute('data-language') ?? 'csharp',
              caption: (n as HTMLElement).getAttribute('data-caption') ?? '',
            }),
          },
        ],
        toDOM: (node) => [
          'pre',
          { 'data-language': String(node.attrs.language), 'data-caption': String(node.attrs.caption ?? '') || null },
          ['code', 0],
        ],
      },
      attrsFrom: (block) => ({
        language: block.payload.kind === 'code' ? block.payload.language : 'csharp',
        wrap: block.payload.kind === 'code' && block.payload.wrap === true,
        numbers: block.payload.kind === 'code' && block.payload.numbers === true,
        caption: block.payload.kind === 'code' ? (block.payload.caption ?? '') : '',
      }),
      spansFor: (block: Block) =>
        sourceSpans(block.payload.kind === 'code' ? block.payload.source : '', block.spans),
      wireFrom: (node) => ({
        type: 'Code' as BlockType,
        payload: {
          kind: 'code' as const,
          language: String(node.attrs.language ?? 'csharp'),
          source: lineText(node),
          wrap: node.attrs.wrap === true,
          numbers: node.attrs.numbers === true,
          caption: String(node.attrs.caption ?? ''),
        },
      }),
      toMarkdown: (node) => {
        const info = formatCodeFenceInfo(String(node.attrs.language ?? ''), String(node.attrs.caption ?? ''));
        return `\`\`\`${info}\n${lineText(node)}\n\`\`\`\n`;
      },
      segmentsFor: (_node, text): readonly AiSegment[] =>
        text.length > 0 ? [{ kind: 'code', text, offset: 0 }] : [],
      realizedView: codeBlockView,
      estimate: (_node, _ctx, text) => {
        // Source scrolls rather than wraps. Height therefore depends on the line count alone.
        const lines = text.length === 0 ? 1 : text.split('\n').length;
        // A folded block draws a fixed screen of code however long it is.
        const shown = Math.min(lines, CODE_FOLD_AT + 1);
        return shown * metrics.bodyLineHeight + metrics.blockPaddingY * 2;
      },
      slash: [
        {
          label: 'Code',
          description: 'CodeDescription',
          icon: 'notes/code',
          hint: '```',
          group: 'insert',
          insert: convertHere('codeBlock'),
        },
      ],
    },
    deps,
  );
}

export function sketchBlock(deps: BlockDeps): AnyBlockModule {
  return defineBlock<{ width: number; align: string }>(
    {
      nodeName: 'sketch',
      wireTypes: ['Sketch'],
      lineKind: 'codeLine',
      attrs: { width: { default: 0 }, align: { default: 'left' } },
      nodeOptions: {
        defining: true,
        parseDOM: [{ tag: 'div[data-sketch]', preserveWhitespace: 'full' }],
        toDOM: () => ['div', { 'data-sketch': '' }, 0],
      },
      attrsFrom: (block) => ({
        width: block.payload.kind === 'sketch' ? block.payload.width : 0,
        align: block.payload.kind === 'sketch' ? block.payload.align : 'left',
      }),
      wireFrom: (node) => ({
        type: 'Sketch' as BlockType,
        payload: {
          kind: 'sketch' as const,
          width: Number(node.attrs.width) || 0,
          align: String(node.attrs.align ?? 'left'),
        },
      }),
      // The DSL is the block text so it round-trips through the line including `\r\n` endings.
      toMarkdown: (node) => `\`\`\`mnemo-sketch\n${lineText(node)}\n\`\`\`\n`,
      segmentsFor: (_node, text): readonly AiSegment[] =>
        text.length > 0 ? [{ kind: 'code', text, offset: 0 }] : [],
      // The height is unknown here so this is a fixed guess.
      estimate: (node) => (Number(node.attrs.width) > 0 ? 240 : 180),
    },
    deps,
  );
}
