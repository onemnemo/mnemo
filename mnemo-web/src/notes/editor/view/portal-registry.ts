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
  deferUntilNear?(target: HTMLElement, onNear: () => void): () => void;
}

export interface PortalRegistryOptions {
  readonly lazyRoot?: () => Element | null;
  readonly nearMargin?: string;
}

export function createPortalRegistry(options: PortalRegistryOptions = {}): PortalRegistry {
  const entries = new Map<string, PortalEntry>();
  const listeners = new Set<() => void>();
  // Keep the snapshot identity between mutations since useSyncExternalStore compares it.
  let snapshot: readonly PortalEntry[] = [];

  function emit(): void {
    snapshot = [...entries.values()];
    for (const listener of listeners) listener();
  }

  const waiting = new Map<Element, () => void>();
  let observer: IntersectionObserver | null = null;

  // One observer for the editor rather than one per block.
  function deferUntilNear(target: HTMLElement, onNear: () => void): () => void {
    const root = options.lazyRoot?.();
    if (!root) {
      onNear();
      return () => {};
    }
    observer ??= new IntersectionObserver(
      (records) => {
        for (const record of records) {
          if (!record.isIntersecting) continue;
          release(record.target);
        }
      },
      { root, rootMargin: options.nearMargin ?? '1200px 0px' },
    );
    waiting.set(target, onNear);
    observer.observe(target);
    watchSelection(root.ownerDocument);
    return () => {
      if (waiting.delete(target)) observer?.unobserve(target);
      if (waiting.size === 0) unwatchSelection();
    };
  }

  function release(target: Element): void {
    const callback = waiting.get(target);
    if (!callback) return;
    observer?.unobserve(target);
    waiting.delete(target);
    if (waiting.size === 0) unwatchSelection();
    callback();
  }

  // A caret inside a block needs its chrome now since the chrome owns that block's keys and paste.
  function onSelectionChange(): void {
    const selection = selectionDoc?.getSelection();
    if (!selection) return;
    const { anchorNode, anchorOffset, focusNode } = selection;
    const starts = [anchorNode?.childNodes[anchorOffset] ?? null, anchorNode, focusNode];
    for (const start of starts) {
      for (let node: Node | null = start; node; node = node.parentNode) {
        if (node instanceof Element && waiting.has(node)) release(node);
      }
    }
  }

  let selectionDoc: Document | null = null;

  function watchSelection(doc: Document): void {
    if (selectionDoc) return;
    selectionDoc = doc;
    doc.addEventListener('selectionchange', onSelectionChange);
  }

  function unwatchSelection(): void {
    selectionDoc?.removeEventListener('selectionchange', onSelectionChange);
    selectionDoc = null;
  }

  const lazy = options.lazyRoot !== undefined && typeof IntersectionObserver !== 'undefined';

  return {
    ...(lazy ? { deferUntilNear } : {}),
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
  mountNow(): void;
  destroy(): void;
}

export function mountPortalNodeView(
  registry: PortalRegistry,
  children: ReactNode,
  options: {
    readonly tag?: keyof HTMLElementTagNameMap;
    readonly className?: string;
    readonly near?: HTMLElement;
  } = {},
): PortalNodeView {
  const key = `nv-${nextKey++}`;
  const container = document.createElement(options.tag ?? 'div');
  if (options.className) container.className = options.className;
  let latest = children;
  let registered = false;
  let cancel: (() => void) | undefined;

  function mountNow(): void {
    cancel?.();
    cancel = undefined;
    if (registered) return;
    registered = true;
    registry.register(key, container, latest);
  }

  if (registry.deferUntilNear) cancel = registry.deferUntilNear(options.near ?? container, mountNow);
  else mountNow();

  return {
    dom: container,
    update(next): void {
      latest = next;
      if (registered) registry.update(key, next);
    },
    mountNow,
    destroy(): void {
      cancel?.();
      cancel = undefined;
      if (registered) registry.unregister(key);
      registered = false;
    },
  };
}
