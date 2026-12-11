import type { Node as PMNode } from 'prosemirror-model';
import type { Decoration, EditorView, NodeView, NodeViewConstructor } from 'prosemirror-view';
import type { BlockRegistry } from '../registry/build';
import type { WindowingContext } from './context';
import { drawNode } from '../view/draw-node';
import { childAtStart } from '../view/fragment-index';

export const SHELL_ATTRIBUTE = 'data-shell';

// Marks a block as live. The decoration has no attributes because the flag is read from outerDeco.
function isLiveDecoration(deco: readonly Decoration[]): boolean {
  for (const d of deco) if ((d.spec as { live?: boolean } | undefined)?.live === true) return true;
  return false;
}

// The blocks of a shell never reach the schema. Any attribute that can change the outer element is therefore part
// of the key.
function templateKey(node: PMNode): string {
  const parts: string[] = [node.type.name];
  for (const name of Object.keys(node.attrs)) {
    if (name === 'sid' || name === 'id' || name === 'order' || name === 'meta') continue;
    const value: unknown = node.attrs[name];
    parts.push(`${name}=${typeof value === 'string' ? (value.length > 24 ? 'long' : value) : JSON.stringify(value)}`);
  }
  return parts.join('|');
}

// A view is built while its position is still the one ProseMirror passed in. The position then tells whether the
// node is at the top level.
function isTopLevel(view: EditorView, node: PMNode, getPos: () => number | undefined): boolean {
  const pos = getPos();
  if (pos === undefined) return false;
  const doc = view.state.doc;
  const index = childAtStart(doc.content, pos);
  return index >= 0 && doc.child(index) === node;
}

function liveView(inner: NodeView, node: PMNode): NodeView {
  let current = node;
  return {
    dom: inner.dom,
    contentDOM: inner.contentDOM,
    update(next, deco, innerDeco) {
      if (!isLiveDecoration(deco)) return false;
      // Without an update of its own a view follows the ProseMirror rule for a replaced node.
      const kept = inner.update
        ? inner.update(next, deco, innerDeco)
        : (inner.contentDOM != null || next.isLeaf) && next.sameMarkup(current);
      if (kept) current = next;
      return kept;
    },
    ignoreMutation: inner.ignoreMutation ? (mutation) => inner.ignoreMutation!(mutation) : undefined,
    stopEvent: inner.stopEvent ? (event) => inner.stopEvent!(event) : undefined,
    selectNode: inner.selectNode ? () => inner.selectNode!() : undefined,
    deselectNode: inner.deselectNode ? () => inner.deselectNode!() : undefined,
    setSelection: inner.setSelection ? (anchor, head, root) => inner.setSelection!(anchor, head, root) : undefined,
    destroy: inner.destroy ? () => inner.destroy!() : undefined,
  };
}

// Wraps the view of every block type so a top-level block can be rebuilt as a live view or as an empty shell of the same outer shape.
export function wrapForWindowing(
  nodeViews: Record<string, NodeViewConstructor>,
  registry: BlockRegistry,
  ctx: WindowingContext,
): Record<string, NodeViewConstructor> {
  const wrapped: Record<string, NodeViewConstructor> = {};
  const templates = new Map<string, { element: HTMLElement; sid: string }>();

  for (const module of registry.modules) {
    const name = module.nodeName;
    const original = nodeViews[name] ?? drawNode;
    wrapped[name] = (node, view, getPos, outerDeco, innerDeco) => {
      if (!isTopLevel(view, node, getPos)) return original(node, view, getPos, outerDeco, innerDeco);

      if (isLiveDecoration(outerDeco)) {
        return liveView(original(node, view, getPos, outerDeco, innerDeco), node);
      }

      const key = templateKey(node);
      let template = templates.get(key);
      if (!template) {
        const built = original(node, view, getPos, outerDeco, innerDeco);
        template = { element: (built.dom as HTMLElement).cloneNode(false) as HTMLElement, sid: String(node.attrs.sid ?? '') };
        built.destroy?.();
        templates.set(key, template);
      }

      const dom = template.element.cloneNode(false) as HTMLElement;
      const sid = String(node.attrs.sid ?? '');
      // Class names built from the sid (such as the list label class) are updated to this block's sid.
      if (template.sid.length > 0 && sid !== template.sid && dom.className.includes(template.sid)) {
        dom.className = dom.className.split(template.sid).join(sid);
      }
      dom.setAttribute(SHELL_ATTRIBUTE, '');
      dom.setAttribute('contenteditable', 'false');
      dom.setAttribute('aria-hidden', 'true');
      let height = ctx.model.heightOfNode(node);
      dom.style.height = `${String(height)}px`;
      let current = node;
      return {
        dom,
        update(next, deco) {
          if (isLiveDecoration(deco)) return false;
          if (next.type !== current.type || templateKey(next) !== key) return false;
          current = next;
          const nextHeight = ctx.model.heightOfNode(next);
          if (nextHeight !== height) {
            height = nextHeight;
            dom.style.height = `${String(height)}px`;
          }
          return true;
        },
        // A shell has no content for the browser to change.
        ignoreMutation: () => true,
        stopEvent: () => false,
      };
    };
  }
  return { ...nodeViews, ...wrapped };
}
