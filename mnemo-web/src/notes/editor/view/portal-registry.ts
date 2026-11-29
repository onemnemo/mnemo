import type { ReactNode } from 'react';

export interface PortalEntry {
  readonly key: string;
  readonly container: HTMLElement;
  readonly children: ReactNode;
}

export interface PortalRegistry {
  register(key: string, container: HTMLElement, children: ReactNode): void;
  update(key: string, children: ReactNode): void;
  unregister(key: string): void;
  subscribe(listener: () => void): () => void;
  getEntries(): readonly PortalEntry[];
  readonly size: number;
}

export function createPortalRegistry(): PortalRegistry {
  const entries = new Map<string, PortalEntry>();
  const listeners = new Set<() => void>();
  // Keep the snapshot identity between mutations since useSyncExternalStore compares it.
  let snapshot: readonly PortalEntry[] = [];

  function emit(): void {
    snapshot = [...entries.values()];
    for (const listener of listeners) listener();
  }

  return {
    register(key, container, children): void {
      entries.set(key, { key, container, children });
      emit();
    },
    update(key, children): void {
      const current = entries.get(key);
      // A late update must not resurrect a removed portal.
      if (!current) return;
      entries.set(key, { ...current, children });
      emit();
    },
    unregister(key): void {
      if (entries.delete(key)) emit();
    },
    subscribe(listener): () => void {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    getEntries(): readonly PortalEntry[] {
      return snapshot;
    },
    get size(): number {
      return entries.size;
    },
  };
}

let nextKey = 0;

export interface PortalNodeView {
  readonly dom: HTMLElement;
  update(children: ReactNode): void;
  destroy(): void;
}

export function mountPortalNodeView(
  registry: PortalRegistry,
  children: ReactNode,
  options: { readonly tag?: keyof HTMLElementTagNameMap; readonly className?: string } = {},
): PortalNodeView {
  const key = `nv-${nextKey++}`;
  const container = document.createElement(options.tag ?? 'div');
  if (options.className) container.className = options.className;
  registry.register(key, container, children);

  return {
    dom: container,
    update(next): void {
      registry.update(key, next);
    },
    destroy(): void {
      registry.unregister(key);
    },
  };
}
