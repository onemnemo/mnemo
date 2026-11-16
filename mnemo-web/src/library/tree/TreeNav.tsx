import { useLayoutEffect, useRef, useState } from 'react';
import type { FocusEvent, KeyboardEvent, ReactNode } from 'react';

import { createTabStopStore, TabStopContext } from './tab-stop';
import { treeKeyAction, type NavItem } from './tree-keys';

const ITEM = '[role="treeitem"][data-tree-key]';

function itemsOf(tree: HTMLElement): NavItem[] {
  return Array.from(tree.querySelectorAll<HTMLElement>(ITEM), (element) => {
    const expanded = element.getAttribute('aria-expanded');
    return {
      key: element.dataset.treeKey ?? '',
      depth: Number(element.dataset.rowDepth ?? 0),
      expanded: expanded === null ? undefined : expanded === 'true',
      locked: element.dataset.rowLocked === 'true',
    };
  });
}

/** Whether focus arrived by keyboard. A click on the tree between rows is not a reason to scroll. */
function keyboardFocused(element: EventTarget): boolean {
  try {
    return (element as HTMLElement).matches(':focus-visible');
  } catch {
    return true;
  }
}

/**
 * A `tree` with arrow-key navigation. Only keys pressed on a row itself are handled.
 * Keys typed into a field or a menu inside a row belong to that control.
 */
export function TreeNav({
  label,
  keys,
  fallbackKey,
  onToggle,
  items,
  onFocusRow,
  isDrawn,
  children,
}: {
  label: string;
  /** Tree keys of the rows now shown, in order. */
  keys: readonly string[];
  /** The Tab stop before focus enters the tree: the open note's row, or the first row. */
  fallbackKey: string | null;
  onToggle: (kind: string, id: string) => void;
  /** Every row of a tree that draws only some of them. Without it the drawn rows are the tree. */
  items?: readonly NavItem[];
  /** Focuses a row, scrolling it into the drawn slice first when it is not in it. */
  onFocusRow?: (key: string) => void;
  /** Whether a row is in the DOM. The tree itself takes the Tab stop while the stop row is not. */
  isDrawn?: (key: string) => boolean;
  children: ReactNode;
}) {
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const tabKey = activeKey !== null && keys.includes(activeKey) ? activeKey : fallbackKey;
  const [store] = useState(() => createTabStopStore(tabKey));
  useLayoutEffect(() => store.set(tabKey), [store, tabKey]);

  const treeRef = useRef<HTMLDivElement>(null);
  const focusedKey = useRef<string | null>(null);
  const rescuing = useRef(false);

  // A focused row that scrolls out of the drawn slice is removed, which would drop focus on the page.
  // Hand it to the tree itself, which then takes the Tab stop and answers the arrow keys.
  useLayoutEffect(() => {
    const tree = treeRef.current;
    const key = focusedKey.current;
    if (!tree) return;
    // The stop row came back into the slice while the tree held focus, so hand focus to it.
    if (tabKey !== null && isDrawn?.(tabKey) && document.activeElement === tree) {
      Array.from(tree.querySelectorAll<HTMLElement>(ITEM))
        .find((element) => element.dataset.treeKey === tabKey)
        ?.focus({ preventScroll: true });
      return;
    }
    if (key === null || !isDrawn || isDrawn(key)) return;
    const active = document.activeElement;
    if (active && active !== document.body) return;
    rescuing.current = true;
    tree.focus({ preventScroll: true });
    rescuing.current = false;
  });

  const onFocus = (event: FocusEvent<HTMLDivElement>) => {
    const key = (event.target as HTMLElement).dataset?.treeKey;
    if ((event.target as HTMLElement).getAttribute('role') === 'treeitem' && key) {
      focusedKey.current = key;
      setActiveKey(key);
    } else if (event.target === event.currentTarget) {
      focusedKey.current = null;
      if (tabKey !== null && !rescuing.current && keyboardFocused(event.target)) onFocusRow?.(tabKey);
    }
  };

  // A row that unmounts fires no blur at all, so a blur on a row still in the page is a real one.
  const onBlur = (event: FocusEvent<HTMLDivElement>) => {
    const target = event.target;
    queueMicrotask(() => {
      if (target.isConnected && focusedKey.current === (target as HTMLElement).dataset?.treeKey) focusedKey.current = null;
    });
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement;
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    // Keys on the tree itself move on from the stop row, which is not drawn.
    const fromTree = target === event.currentTarget;
    if (fromTree ? tabKey === null : target.getAttribute('role') !== 'treeitem') return;
    const from = fromTree ? tabKey : (target.dataset.treeKey ?? '');
    const action = treeKeyAction(items ?? itemsOf(event.currentTarget), from ?? '', event.key);
    if (!action || (fromTree && action.type !== 'focus')) return;
    event.preventDefault();
    if (action.type === 'focus') {
      if (onFocusRow) onFocusRow(action.key);
      else
        Array.from(event.currentTarget.querySelectorAll<HTMLElement>(ITEM))
          .find((element) => element.dataset.treeKey === action.key)
          ?.focus();
    } else {
      onToggle(target.dataset.rowKind ?? '', target.dataset.rowId ?? '');
    }
  };

  return (
    <TabStopContext.Provider value={store}>
      <div
        role="tree"
        aria-label={label}
        tabIndex={tabKey !== null && isDrawn && !isDrawn(tabKey) ? 0 : undefined}
        ref={treeRef}
        className="outline-none"
        onFocus={onFocus}
        onBlur={onBlur}
        onKeyDown={onKeyDown}
      >
        {children}
      </div>
    </TabStopContext.Provider>
  );
}
