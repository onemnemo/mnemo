import type { EditorView, NodeViewConstructor } from 'prosemirror-view';
import type { BlockRegistry } from '../registry/build';
import type { BlockShellHost, EditorServices } from '../registry/types';
import { createHeightReserver } from './reserved-height';

function realizedHost(): BlockShellHost {
  return {
    mode: 'realized',
    requestMode() {},
    destroy() {},
  };
}

const noServices: EditorServices = {
  resolveNoteTitle: () => undefined,
  assetUrl: () => null,
  assetFault: () => Promise.resolve('missing'),
  uploadAsset: () => Promise.reject(new Error('No asset uploader mounted')),
};

export function resolveServices(partial?: Partial<EditorServices>): EditorServices {
  return { ...noServices, ...partial };
}

export interface NodeViewOptions {
  readonly reserveHeights?: boolean;
}

export function toNodeViews(
  registry: BlockRegistry,
  services: EditorServices,
  options: NodeViewOptions = {},
): Record<string, NodeViewConstructor> {
  const nodeViews: Record<string, NodeViewConstructor> = {};
  const withRegistry: EditorServices = { ...services, registry };
  const reserver = options.reserveHeights ? createHeightReserver(registry) : null;

  for (const [nodeName, factory] of registry.realizedViews) {
    const sizer = reserver?.sizes(nodeName) ? reserver : null;
    nodeViews[nodeName] = (node, view: EditorView, getPos) => {
      const host = realizedHost();
      const realized = factory({ node, view, getPos, attrs: node.attrs, host, services: withRegistry });
      const height = sizer?.track(view, node, realized.dom) ?? null;

      return {
        dom: realized.dom,
        contentDOM: realized.contentDOM ?? null,
        // Left undefined so ProseMirror rebuilds the node instead of skipping it.
        update: realized.update
          ? (updated) => {
              const kept = realized.update!(updated);
              if (kept) height?.update(updated);
              return kept;
            }
          : undefined,
        ignoreMutation: realized.ignoreMutation
          ? (mutation) => realized.ignoreMutation!(mutation)
          : undefined,
        stopEvent: realized.stopEvent ? (event) => realized.stopEvent!(event) : undefined,
        destroy: () => {
          realized.destroy?.();
          host.destroy();
        },
      };
    };
  }

  if (reserver) Object.assign(nodeViews, reserver.proseViews(new Set(registry.realizedViews.keys())));

  return nodeViews;
}
