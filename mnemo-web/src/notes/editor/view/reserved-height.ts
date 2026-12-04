// Only written while detached or inside a ProseMirror update so the mutation observer is paused.

import { DOMSerializer, type DOMOutputSpec, type Node as PMNode } from 'prosemirror-model';
import type { EditorView, NodeView, NodeViewConstructor } from 'prosemirror-view';
import type { BlockRegistry } from '../registry/build';
import type { EstimateContext } from '../registry/types';

// The note column width, max-w-[760px] less its horizontal padding.
// Fixed so resizes never touch the DOM.
export const NOTE_CONTENT_WIDTH = 680;

// Passing attrs stops array attrs being spliced into markup.
const renderNodeSpec = DOMSerializer.renderSpec as (
  doc: Document,
  structure: DOMOutputSpec,
  xmlNS: string | null,
  blockArraysIn: Record<string, unknown>,
) => { dom: Node; contentDOM?: HTMLElement };

export function heightEstimator(registry: BlockRegistry, availableWidth: number): (node: PMNode) => number {
  const context: EstimateContext = {
    availableWidth,
    estimateChild: (node) => estimate(node),
  };
  function estimate(node: PMNode): number {
    const estimator = registry.estimators.get(node.type.name);
    if (!estimator) return 0;
    return Math.round(estimator(node, context));
  }
  return estimate;
}

const reserved = new WeakMap<HTMLElement, number>();

// The one writer of contain-intrinsic-size, so the estimate and the measured height cannot disagree about what is in the DOM.
// The plain length is written first so an engine that rejects the auto form keeps it.
export function writeReservedHeight(dom: HTMLElement, height: number): void {
  if ((reserved.get(dom) ?? 0) === height) return;
  if (height > 0) {
    dom.style.setProperty('contain-intrinsic-size', `${String(height)}px`);
    dom.style.setProperty('contain-intrinsic-size', `auto ${String(height)}px`);
  } else {
    dom.style.removeProperty('contain-intrinsic-size');
  }
  reserved.set(dom, height);
}

function namedInContent(registry: BlockRegistry): Set<string> {
  const named = new Set<string>();
  for (const spec of Object.values(registry.nodeSpecs)) {
    for (const token of spec.content?.match(/\w+/g) ?? []) {
      if (token in registry.nodeSpecs) named.add(token);
    }
  }
  return named;
}

export interface ReservedHeight {
  update(node: PMNode): void;
}

export interface HeightReserver {
  sizes(nodeName: string): boolean;
  // A view never changes parent so the answer holds for its lifetime.
  track(view: EditorView, node: PMNode, dom: HTMLElement): ReservedHeight | null;
  proseViews(skip: ReadonlySet<string>): Record<string, NodeViewConstructor>;
}

export function createHeightReserver(
  registry: BlockRegistry,
  availableWidth: number = NOTE_CONTENT_WIDTH,
): HeightReserver {
  const estimate = heightEstimator(registry, availableWidth);
  // Keyed by document so a stale set is never used. doc.resolve scans the children linearly.
  const topLevelByDoc = new WeakMap<PMNode, Set<PMNode>>();

  function isTopLevel(view: EditorView, node: PMNode): boolean {
    const doc = view.state.doc;
    let children = topLevelByDoc.get(doc);
    if (!children) {
      const built = new Set<PMNode>();
      doc.forEach((child) => built.add(child));
      topLevelByDoc.set(doc, built);
      children = built;
    }
    return children.has(node);
  }

  function track(view: EditorView, node: PMNode, dom: HTMLElement): ReservedHeight | null {
    if (!isTopLevel(view, node)) return null;
    let current = node;
    writeReservedHeight(dom, estimate(node));
    return {
      update(next) {
        if (next === current) return;
        current = next;
        writeReservedHeight(dom, estimate(next));
      },
    };
  }

  function proseView(type: string): NodeViewConstructor {
    return (node, view) => {
      const toDOM = node.type.spec.toDOM;
      if (!toDOM) throw new Error(`${type} has no toDOM to render`);
      const rendered = renderNodeSpec(document, toDOM(node), null, node.attrs);
      const dom = rendered.dom as HTMLElement;
      const height = track(view, node, dom);
      let current = node;
      const nodeView: NodeView = {
        dom,
        contentDOM: rendered.contentDOM ?? null,
        // Keep only same-markup updates, as ProseMirror does.
        update(next) {
          if (!next.sameMarkup(current)) return false;
          current = next;
          height?.update(next);
          return true;
        },
      };
      return nodeView;
    };
  }

  return {
    sizes: (nodeName) => registry.estimators.has(nodeName),
    track,
    proseViews(skip) {
      const nestedOnly = namedInContent(registry);
      const views: Record<string, NodeViewConstructor> = {};
      for (const name of registry.estimators.keys()) {
        if (skip.has(name) || nestedOnly.has(name) || !registry.nodeSpecs[name]?.toDOM) continue;
        views[name] = proseView(name);
      }
      return views;
    },
  };
}
