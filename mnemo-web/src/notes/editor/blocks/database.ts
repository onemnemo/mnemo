// The database block refers to a database by id. Its view is a React island with no contentDOM. ProseMirror
// ignores its mutations and events. Without database services it shows a neutral line.

import type { Node as PMNode } from 'prosemirror-model';
import { createElement } from 'react';
import type {
  AnyBlockModule,
  EditorServices,
  RealizedBlockView,
  RealizedBlockViewArgs,
} from '../registry/types';
import type { BlockType } from '../../model/types';
import { plainSpan } from '../../model/spans';
import { editorText } from '../editor-text';
import { mountPortalNodeView, type PortalNodeView } from '../view/portal-registry';
import { DatabaseBlock } from './DatabaseBlock';
import { defineBlock, type BlockDeps } from './shared';
import { insertDatabaseInline, insertDatabasePage } from './slash-insert';

const ROOT = 'notes-database-block';

/**
 * The height of a ready inline block without its margins. It is the title line (32), a gap (6), the tab bar
 * (36), a gap (10), the header row (36) and two rows (38 each). The stylesheet reserves the same height while
 * loading.
 */
const ESTIMATED_HEIGHT = 173;

function databaseIdOf(node: PMNode): string {
  return String(node.attrs.databaseId ?? '');
}

export function databaseBlockView(
  args: RealizedBlockViewArgs<Record<string, unknown>>,
): RealizedBlockView {
  const { services } = args;
  const dom = document.createElement('div');
  dom.className = ROOT;
  dom.setAttribute('contenteditable', 'false');
  dom.setAttribute('role', 'group');
  dom.setAttribute('aria-label', editorText('DatabaseBlock'));

  // Read once at creation. A note that turns read only later (deleted elsewhere) does not rebuild the node view.
  // The island therefore also reads the surface's editable context.
  const editable = args.view.editable;
  const reads = services.databases;
  const portals = services.portals;
  let island: PortalNodeView | null = null;

  if (reads && portals) {
    // Marks the block as drawn by the island. The mark reserves its minimum height.
    dom.setAttribute('data-database-island', '');
    island = mountPortalNodeView(
      portals,
      createElement(DatabaseBlock, { services: reads, databaseId: databaseIdOf(args.node), editable }),
    );
    dom.appendChild(island.dom);
  } else {
    dom.textContent = editorText('Database');
  }

  return {
    dom,
    update: (node: PMNode) => {
      if (node.type !== args.node.type) return false;
      if (reads && island) {
        island.update(createElement(DatabaseBlock, { services: reads, databaseId: databaseIdOf(node), editable }));
      }
      return true;
    },
    ignoreMutation: (mutation) => mutation.type !== 'selection',
    stopEvent: (event) => event.target instanceof Node && island !== null && island.dom.contains(event.target),
    destroy: () => {
      island?.destroy();
    },
  };
}

/**
 * True only where the host provides a way to make databases. A read-only view provides none and the row would do
 * nothing there.
 */
function creationAllowed(services: EditorServices | undefined): boolean {
  return services?.databaseCreation?.creationAllowed() === true;
}

export function databaseBlock(deps: BlockDeps): AnyBlockModule {
  return defineBlock<{ databaseId: string }>(
    {
      nodeName: 'database',
      wireTypes: ['Database'],
      // A child of this block is never drawn and the schema allows none. A stored child opens as the following
      // sibling (see `normalizeBlocks`).
      content: 'line',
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
      estimate: () => ESTIMATED_HEIGHT,
      holdsCaret: false,
      realizedView: databaseBlockView,
      slash: [
        // Inline is first because the drag ghost and the gutter use the icon of a node's first row.
        {
          label: 'DatabaseInline',
          description: 'DatabaseInlineDescription',
          icon: 'notes/database',
          keywords: ['table', 'rows', 'grid', 'spreadsheet', 'data'],
          group: 'insert',
          available: creationAllowed,
          insert: insertDatabaseInline,
        },
        {
          label: 'DatabasePage',
          description: 'DatabasePageDescription',
          icon: 'notes/database-page',
          keywords: ['table', 'rows', 'grid', 'spreadsheet', 'data', 'subpage', 'nested'],
          group: 'insert',
          available: creationAllowed,
          insert: insertDatabasePage,
        },
      ],
    },
    deps,
  );
}
