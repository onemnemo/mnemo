/**
 * The database block: a reference to a database by id, drawn from the database
 * and never from the block.
 *
 * Like the page reference it carries a line on the wire, its spans are cleared
 * on read, and its view has no `contentDOM`, so nothing inside it is editable
 * text. It writes nothing to markdown and has no find text.
 */

import type { Node as PMNode } from 'prosemirror-model';
import type { AnyBlockModule, RealizedBlockView, RealizedBlockViewArgs } from '../registry/types';
import type { BlockType } from '../../model/types';
import { plainSpan } from '../../model/spans';
import { editorText } from '../editor-text';
import { defineBlock, metrics, type BlockDeps } from './shared';

const ROOT = 'notes-database-block';

function databaseIdOf(node: PMNode): string {
  return String(node.attrs.databaseId ?? '');
}

export function databaseBlockView(
  args: RealizedBlockViewArgs<Record<string, unknown>>,
): RealizedBlockView {
  const dom = document.createElement('div');
  dom.className = ROOT;
  dom.setAttribute('contenteditable', 'false');
  dom.setAttribute('role', 'group');
  dom.setAttribute('aria-label', editorText('DatabaseBlock'));
  dom.textContent = editorText('Database');

  return {
    dom,
    update: (node: PMNode) => node.type === args.node.type,
    ignoreMutation: (mutation) => mutation.type !== 'selection',
  };
}

export function databaseBlock(deps: BlockDeps): AnyBlockModule {
  return defineBlock<{ databaseId: string }>(
    {
      nodeName: 'database',
      wireTypes: ['Database'],
      attrs: { databaseId: { default: '' } },
      nodeOptions: {
        parseDOM: [
          {
            tag: 'div[data-database-id]',
            getAttrs: (n) => ({
              databaseId: (n as HTMLElement).getAttribute('data-database-id') ?? '',
            }),
          },
        ],
        toDOM: (node) => ['div', { 'data-database-id': databaseIdOf(node) }],
      },
      attrsFrom: (block) => ({
        databaseId: block.payload.kind === 'database' ? block.payload.databaseId : '',
      }),
      spansFor: () => [plainSpan('')],
      wireFrom: (node) => ({
        type: 'Database' as BlockType,
        payload: { kind: 'database' as const, databaseId: databaseIdOf(node) },
      }),
      toMarkdown: () => '',
      segmentsFor: () => [],
      estimate: () => metrics.bodyLineHeight + 6,
      holdsCaret: false,
      realizedView: databaseBlockView,
    },
    deps,
  );
}
