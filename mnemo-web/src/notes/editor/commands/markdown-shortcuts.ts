import { TextSelection, type EditorState, type Transaction } from 'prosemirror-state';
import type { InputTriggerContribution } from '../registry/types';
import {
  blockContext,
  convertBlockType,
  isContentVisuallyEmpty,
  landCaretAfterConversion,
} from './structure';

function convertLeadingMarker(state: EditorState, targetNodeName: string): Transaction | null {
  const ctx = blockContext(state);
  if (!ctx) return null;
  const { block, blockPos, offset } = ctx;
  const target = state.schema.nodes[targetNodeName];
  if (!target) return null;

  const tr = state.tr;
  convertBlockType(tr, blockPos, block, target, { content: 'preserve' });
  if (offset > 0) tr.delete(blockPos + 2, blockPos + 2 + offset);
  tr.setSelection(TextSelection.create(tr.doc, blockPos + 2));
  return tr;
}

function convertWholeLine(
  state: EditorState,
  targetNodeName: string,
  attrs?: Record<string, unknown>,
): Transaction | null {
  const ctx = blockContext(state);
  if (!ctx) return null;
  const { block, blockPos, line, offset } = ctx;
  // An inline atom such as an equation counts as content.
  const after = line.content.cut(offset);
  if (!isContentVisuallyEmpty(after)) return null;

  const target = state.schema.nodes[targetNodeName];
  if (!target) return null;

  const tr = state.tr;
  convertBlockType(tr, blockPos, block, target, { attrs, content: 'clear' });
  // The caret moves afterwards since a divider cannot hold one.
  return landCaretAfterConversion(tr, blockPos);
}

// The anchors make the marker the whole prefix so offset is the marker length.
export function markdownShortcutTriggers(): readonly InputTriggerContribution[] {
  const heading = (level: number): InputTriggerContribution => ({
    id: `markdown.heading${String(level)}`,
    match: new RegExp(`^#{${String(level)}} $`),
    handler: (state) => convertWholeLine(state, 'heading', { level }),
  });

  return [
    {
      id: 'markdown.bullet',
      match: /^[-*+] $/,
      handler: (state) => convertLeadingMarker(state, 'bulletItem'),
    },
    {
      id: 'markdown.numbered',
      // Only `1. ` opens a list and a typed date such as `2. oktober` stays text.
      match: /^1\. $/,
      handler: (state) => convertLeadingMarker(state, 'numberedItem'),
    },
    heading(1),
    heading(2),
    heading(3),
    heading(4),
    {
      id: 'markdown.checklist',
      match: /^\[ ?\] $/,
      handler: (state) => convertWholeLine(state, 'checklistItem'),
    },
    {
      id: 'markdown.quote',
      match: /^> $/,
      handler: (state) => convertWholeLine(state, 'quote'),
    },
    {
      id: 'markdown.code',
      match: /^``` $/,
      handler: (state) => convertWholeLine(state, 'codeBlock', { language: 'csharp' }),
    },
    {
      id: 'markdown.divider',
      match: /^--- $/,
      handler: (state) => convertWholeLine(state, 'divider'),
    },
  ];
}
