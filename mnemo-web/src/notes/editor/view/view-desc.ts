import type { Node as PMNode } from 'prosemirror-model';
import type { Decoration, DecorationSet, EditorView } from 'prosemirror-view';

/** What ProseMirror keeps for each drawn node. Its types leave this out. Every read of it goes through here. */
export interface ViewDesc {
  parent: ViewDesc | undefined;
  node: PMNode | undefined;
  children: ViewDesc[];
  dom: Node;
  contentDOM: HTMLElement | null;
  dirty: number;
  outerDeco: readonly Decoration[];
  innerDeco: DecorationSet;
  update(node: PMNode, outer: readonly Decoration[], inner: DecorationSet, view: EditorView): boolean;
  updateChildren(view: EditorView, pos: number): void;
  posBeforeChild(child: ViewDesc): number;
  markDirty(from: number, to: number): void;
  markParentsDirty(): void;
  readonly size: number;
  readonly border: number;
  readonly contentLost: boolean;
  destroy(): void;
}

/** The drawn document, with one child per top-level block. Null once the view is destroyed. */
export function docViewOf(view: EditorView): ViewDesc | null {
  return (view as unknown as { docView: ViewDesc | null }).docView;
}
