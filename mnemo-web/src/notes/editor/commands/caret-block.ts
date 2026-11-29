import type { Node as PMNode, ResolvedPos } from 'prosemirror-model';
import type { EditorState } from 'prosemirror-state';

export interface BlockContext {
  readonly block: PMNode;
  readonly blockPos: number;
  readonly line: PMNode;
  readonly offset: number;
}

export function blockContext(state: EditorState): BlockContext | null {
  return blockContextAt(state.selection.$from);
}

export function canTypeAt(state: EditorState): boolean {
  const context = blockContext(state);
  return context !== null && context.line.type.spec.code !== true;
}

export function blockContextAt($from: ResolvedPos): BlockContext | null {
  const line = $from.parent;
  if (!line.isTextblock || $from.depth < 1) return null;
  const blockDepth = $from.depth - 1;
  return {
    block: $from.node(blockDepth),
    blockPos: $from.before(blockDepth),
    line,
    offset: $from.parentOffset,
  };
}
