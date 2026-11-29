// The schema accepts every wire Block because a rejected shape would quarantine the whole note.

import type { AnyBlockModule } from '../registry/types';
import type { BlockType } from '../../model/types';
import { plainSpan } from '../../model/spans';
import { defineBlock, metrics, type BlockDeps } from './shared';
import { insertAtomicBlock, insertPageBlock } from './slash-insert';
import { equationBlockView } from './equation-block-view';
import { pageBlockView } from './page-view';
import { symbolSlashRow } from '../symbols/slash-row';

// The C# converter force-clears spans so nothing renders behind the payload.
const noSpans = () => [plainSpan('')];

export function dividerBlock(deps: BlockDeps): AnyBlockModule {
  return defineBlock(
    {
      nodeName: 'divider',
      wireTypes: ['Divider'],
      nodeOptions: { parseDOM: [{ tag: 'hr' }], toDOM: () => ['hr'] },
      attrsFrom: () => ({}),
      wireFrom: () => ({ type: 'Divider' as BlockType, payload: { kind: 'empty' as const } }),
      toMarkdown: () => '---\n',
      estimate: () => metrics.bodyLineHeight,
      holdsCaret: false,
      slash: [
        {
          label: 'Divider',
          description: 'DividerDescription',
          icon: 'notes/divider',
          hint: '---',
          group: 'insert',
          insert: insertAtomicBlock('divider'),
        },
      ],
    },
    deps,
  );
}

export function equationBlockModule(deps: BlockDeps): AnyBlockModule {
  return defineBlock<{ latex: string }>(
    {
      nodeName: 'equationBlock',
      wireTypes: ['Equation'],
      attrs: { latex: { default: '' } },
      nodeOptions: {
        parseDOM: [
          {
            tag: 'div[data-equation-block]',
            getAttrs: (n) => ({
              latex: (n as HTMLElement).getAttribute('data-equation-block') ?? '',
            }),
          },
        ],
        toDOM: (node) => ['div', { 'data-equation-block': String(node.attrs.latex) }],
      },
      attrsFrom: (block) => ({
        latex: block.payload.kind === 'equation' ? block.payload.latex : '',
      }),
      // Stale spans would put an editable caret inside text nothing reads.
      spansFor: noSpans,
      wireFrom: (node) => ({
        type: 'Equation' as BlockType,
        payload: { kind: 'equation' as const, latex: String(node.attrs.latex ?? '') },
      }),
      toMarkdown: (node) => `$$\n${String(node.attrs.latex ?? '')}\n$$\n`,
      segmentsFor: (node) => {
        const latex = String(node.attrs.latex ?? '');
        return latex.length > 0 ? [{ kind: 'equation' as const, text: latex, offset: 0 }] : [];
      },
      estimate: () => 64,
      holdsCaret: false,
      realizedView: equationBlockView,
      slash: [
        {
          label: 'Equation',
          description: 'EquationDescription',
          icon: 'notes/equation',
          // Nothing turns `$$` into a block while typing.
          hint: '$$',
          group: 'insert',
          insert: insertAtomicBlock('equationBlock'),
        },
        symbolSlashRow,
      ],
    },
    deps,
  );
}

// The title is never stored so a rename does not dirty every note that links to it.
export function pageBlock(deps: BlockDeps): AnyBlockModule {
  return defineBlock<{ referenceNoteId: string }>(
    {
      nodeName: 'page',
      wireTypes: ['Page'],
      attrs: { referenceNoteId: { default: '' } },
      nodeOptions: {
        parseDOM: [
          {
            tag: 'a[data-page-ref]',
            getAttrs: (n) => ({
              referenceNoteId: (n as HTMLElement).getAttribute('data-page-ref') ?? '',
            }),
          },
        ],
        toDOM: (node) => ['a', { 'data-page-ref': String(node.attrs.referenceNoteId) }],
      },
      attrsFrom: (block) => ({
        referenceNoteId: block.payload.kind === 'page' ? block.payload.referenceNoteId : '',
      }),
      spansFor: noSpans,
      wireFrom: (node) => ({
        type: 'Page' as BlockType,
        payload: {
          kind: 'page' as const,
          referenceNoteId: String(node.attrs.referenceNoteId ?? ''),
        },
      }),
      // The `page:` prefix matches the desktop dialect so the card round-trips across both apps.
      toMarkdown: (node) => `[[page:${String(node.attrs.referenceNoteId ?? '')}]]\n`,
      segmentsFor: () => [],
      estimate: () => metrics.bodyLineHeight + 6,
      holdsCaret: false,
      realizedView: pageBlockView,
      slash: [
        {
          label: 'Page',
          description: 'PageDescription',
          icon: 'common/file-text',
          keywords: ['subpage', 'nested', 'note', 'link'],
          group: 'insert',
          insert: insertPageBlock,
        },
      ],
    },
    deps,
  );
}
