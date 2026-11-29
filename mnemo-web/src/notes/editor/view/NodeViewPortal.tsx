import { useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import type { ReactNode } from 'react';
import type { PortalRegistry } from './portal-registry';

export function NodeViewPortals({ registry }: { registry: PortalRegistry }): ReactNode {
  const entries = useSyncExternalStore(
    registry.subscribe,
    registry.getEntries,
    registry.getEntries,
  );
  return entries.map((entry) => createPortal(entry.children, entry.container, entry.key));
}
