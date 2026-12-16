// Items are sibling nodes with no wrapping list node. A nested list is the item's block children moved whole by the nesting commands.

import type { Node as PMNode } from 'prosemirror-model';
import type { AnyBlockModule, MdContext } from '../registry/types';
import type { BlockType } from '../../model/types';
import { defineBlock, type BlockDeps } from './shared';
import { convertHere } from './slash-insert';
import { listItemClass } from './list-start';
import { checklistView } from './checklist-view';

/** CommonMark readers need the sub-list indented to the content column to nest it. */
function nestedMarkdown(node: PMNode, ctx: MdContext, indent: string): string {
  return ctx.serializeChildren(node).replace(/^(?=.)/gm, indent);
}

export function bulletItemBlock(deps: BlockDeps): AnyBlockModule {
  return defineBlock(
    {
      nodeName: 'bulletItem',
      wireTypes: ['BulletList'],
      nodeOptions: {
        parseDOM: [{ tag: 'li[data-bullet]' }],
        toDOM: () => ['li', { 'data-bullet': '' }, 0],
      },
      attrsFrom: () => ({}),
      wireFrom: () => ({ type: 'BulletList' as BlockType, payload: { kind: 'empty' as const } }),
      toMarkdown: (node, ctx, inline) => `- ${inline}\n${nestedMarkdown(node, ctx, '  ')}`,
      slash: [
        {
          label: 'BulletList',
          description: 'BulletListDescription',
          icon: 'notes/bullet-list',
          hint: '-',
          group: 'text',
          insert: convertHere('bulletItem'),
        },
      ],
    },
    deps,
  );
}

/** A stored index goes stale when a block is inserted above it. Numbers are recomputed from the run's start. */
export function numberedItemBlock(deps: BlockDeps): AnyBlockModule {
  return defineBlock(
    {
      nodeName: 'numberedItem',
      wireTypes: ['NumberedList'],
      nodeOptions: {
        parseDOM: [{ tag: 'li[data-numbered]' }],
        toDOM: (node) => {
          const sid = String(node.attrs.sid ?? '');
          return ['li', sid === '' ? { 'data-numbered': '' } : { 'data-numbered': '', class: listItemClass(sid) }, 0];
        },
      },
      attrsFrom: () => ({}),
      wireFrom: () => ({ type: 'NumberedList' as BlockType, payload: { kind: 'empty' as const } }),
      toMarkdown: (node, ctx, inline) => {
        const marker = `${ctx.listNumber}. `;
        return `${marker}${inline}\n${nestedMarkdown(node, ctx, ' '.repeat(marker.length))}`;
      },
      slash: [
        {
          label: 'NumberedList',
          description: 'NumberedListDescription',
          icon: 'notes/numbered-list',
          hint: '1.',
          group: 'text',
          insert: convertHere('numberedItem'),
        },
      ],
    },
    deps,
  );
}

export function checklistItemBlock(deps: BlockDeps): AnyBlockModule {
  return defineBlock<{ checked: boolean }>(
    {
      nodeName: 'checklistItem',
      wireTypes: ['Checklist'],
      attrs: { checked: { default: false } },
      nodeOptions: {
        parseDOM: [
          {
            tag: 'li[data-checklist]',
            getAttrs: (n) => ({
              checked: (n as HTMLElement).getAttribute('data-checked') === 'true',
            }),
          },
        ],
        toDOM: (node) => [
          'li',
          { 'data-checklist': '', 'data-checked': String(node.attrs.checked === true) },
          0,
        ],
      },
      attrsFrom: (block) => ({
        checked: block.payload.kind === 'checklist' ? block.payload.checked : false,
      }),
      wireFrom: (node) => ({
        type: 'Checklist' as BlockType,
        payload: { kind: 'checklist' as const, checked: node.attrs.checked === true },
      }),
      realizedView: checklistView,
      toMarkdown: (node, ctx, inline) =>
        `- [${node.attrs.checked === true ? 'x' : ' '}] ${inline}\n${nestedMarkdown(node, ctx, '  ')}`,
      slash: [
        {
          label: 'Checklist',
          description: 'ChecklistDescription',
          // The other names people search for, in English and in the UI language.
          keywords: ['task', 'todo', 'to-do'],
          aliasKeys: ['Todo'],
          icon: 'notes/todo',
          hint: '[]',
          group: 'text',
          insert: convertHere('checklistItem'),
        },
      ],
    },
    deps,
  );
}
