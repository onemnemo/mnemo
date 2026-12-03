import { DOMSerializer, type DOMOutputSpec, type Node as PMNode } from 'prosemirror-model';

// Passing attrs stops array attrs being spliced into markup.
const renderSpec = DOMSerializer.renderSpec as (
  doc: Document,
  structure: DOMOutputSpec,
  xmlNS: string | null,
  blockArraysIn: Record<string, unknown>,
) => { dom: Node; contentDOM?: HTMLElement };

/** Draws a block the way ProseMirror does when the block has no view of its own. */
export function drawNode(node: PMNode): { dom: HTMLElement; contentDOM: HTMLElement | null } {
  const toDOM = node.type.spec.toDOM;
  if (!toDOM) throw new Error(`${node.type.name} has no toDOM to render`);
  const { dom, contentDOM } = renderSpec(document, toDOM(node), null, node.attrs);
  return { dom: dom as HTMLElement, contentDOM: contentDOM ?? null };
}
