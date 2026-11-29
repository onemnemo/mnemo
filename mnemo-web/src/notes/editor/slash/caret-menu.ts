import { Plugin, type EditorState, type PluginKey, type Transaction } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';
import { changedRanges } from '../pipeline/invariants';
import { isHistoryRestore } from '../history';
import { caretRect } from '../floating/caret-rect';
import { placeMenu, type Rect } from '../floating/position';
import { anchorInContainer, scrollContainerOf } from '../floating/scroll-container';
import { readToken, type TokenReader, type TriggerToken } from './caret-token';
import { createMenuView, type MenuRow } from './menu-view';

export interface CaretTrigger {
  readonly pos: number;
}

const DISMISS = 'dismiss';

export interface CaretMenuSpec<Row extends MenuRow> {
  readonly key: PluginKey<CaretTrigger | null>;
  readonly reader: TokenReader;
  readonly translate: (key: string) => string;
  readonly listLabel: string;
  readonly variant?: 'blocks' | 'symbols';
  rows(query: string): readonly Row[];
  // Runs with the menu already closed and the trigger still recorded.
  pick(view: EditorView, row: Row, token: TriggerToken): void;
  readonly dismissOnNoMatch: boolean;
  readonly picksOnBareTrigger: boolean;
  attach?(view: EditorView): () => void;
}

function armedTrigger(tr: Transaction, state: EditorState, reader: TokenReader): CaretTrigger | null {
  if (!tr.docChanged) return null;
  if (isHistoryRestore(tr) || tr.getMeta('paste') === true || tr.getMeta('uiEvent') === 'drop') return null;
  const token = readToken(state, reader);
  if (!token) return null;
  const pos = token.from;
  const typed = changedRanges([tr]).some(
    (range) => range.from <= pos && pos < range.to && range.to - range.from === 1,
  );
  return typed ? { pos } : null;
}

function nextTrigger(
  tr: Transaction,
  current: CaretTrigger | null,
  state: EditorState,
  key: PluginKey<CaretTrigger | null>,
  reader: TokenReader,
): CaretTrigger | null {
  if (tr.getMeta(key) === DISMISS) return null;

  let trigger = current;
  if (trigger && tr.docChanged) {
    const mapped = tr.mapping.mapResult(trigger.pos, 1);
    trigger = mapped.deleted ? null : { pos: mapped.pos };
  }
  trigger ??= armedTrigger(tr, state, reader);
  if (!trigger) return null;

  return readToken(state, reader, trigger.pos) ? trigger : null;
}

interface MenuController {
  sync(): void;
  handleKey(event: KeyboardEvent): boolean;
  destroy(): void;
}

function createController<Row extends MenuRow>(view: EditorView, spec: CaretMenuSpec<Row>): MenuController {
  const menu = createMenuView(spec.translate, spec.listLabel, { variant: spec.variant });
  let open = false;
  let rows: readonly Row[] = [];
  let index = 0;
  let query = '';
  let anchor: Rect | null = null;
  // Resolved once per open because walking ancestors reads computed style.
  let scroller: HTMLElement | null = null;

  function syncEditorAria(): void {
    const { dom } = view;
    if (!open) {
      dom.removeAttribute('aria-expanded');
      dom.removeAttribute('aria-controls');
      dom.removeAttribute('aria-activedescendant');
      return;
    }
    dom.setAttribute('aria-expanded', 'true');
    dom.setAttribute('aria-controls', menu.listId);
    const active = menu.rowId(index);
    if (active) dom.setAttribute('aria-activedescendant', active);
    else dom.removeAttribute('aria-activedescendant');
  }

  function close(): void {
    if (!open) return;
    open = false;
    anchor = null;
    scroller = null;
    menu.root.setAttribute('data-hidden', '');
    syncEditorAria();
  }

  // Hiding the DOM is not enough because the next transaction would reopen the menu.
  function dismiss(): void {
    if (!open) return;
    close();
    view.dispatch(view.state.tr.setMeta(spec.key, DISMISS));
  }

  function pick(at: number): void {
    const row = rows[at];
    if (!row) return;
    const trigger = spec.key.getState(view.state);
    const token = trigger ? readToken(view.state, spec.reader, trigger.pos) : null;
    if (!token) return;
    // Close first because a plugin view could otherwise pick a second time.
    close();
    spec.pick(view, row, token);
  }

  function reposition(): void {
    if (!anchor) return;
    // Measured with the previous cap cleared so the placement uses the height the menu needs.
    menu.root.style.maxHeight = '';
    const size = { width: menu.root.offsetWidth, height: menu.root.offsetHeight };
    const viewport = { width: window.innerWidth, height: window.innerHeight };
    const placement = placeMenu(anchor, size, viewport);
    menu.root.style.maxHeight = `${String(placement.maxHeight)}px`;
    menu.root.style.top = `${String(placement.top)}px`;
    menu.root.style.left = `${String(placement.left)}px`;
  }

  function choose(at: number): void {
    if (at === index || at < 0 || at >= rows.length) return;
    index = at;
    menu.select(index);
    syncEditorAria();
  }

  function move(delta: number): void {
    if (rows.length === 0) return;
    choose(Math.min(rows.length - 1, Math.max(0, index + delta)));
  }

  function onOutsidePointer(event: PointerEvent): void {
    if (!open) return;
    const target = event.target;
    if (!(target instanceof Node)) return;
    if (view.dom.contains(target) || menu.root.contains(target)) return;
    dismiss();
  }

  function onViewportChange(): void {
    if (!open || !anchor) return;
    const fresh = caretRect(view);
    if (fresh) anchor = { ...anchor, top: fresh.top, bottom: fresh.bottom };
    if (!anchorInContainer(anchor, scroller)) {
      dismiss();
      return;
    }
    reposition();
  }

  // Capture because scroll events in the note do not bubble to the window.
  document.addEventListener('pointerdown', onOutsidePointer, true);
  window.addEventListener('scroll', onViewportChange, true);
  window.addEventListener('resize', onViewportChange);

  return {
    sync(): void {
      const trigger = spec.key.getState(view.state);
      const token = trigger ? readToken(view.state, spec.reader, trigger.pos) : null;
      // Nothing opens during composition because a pick would replace text the input method owns.
      if (!token || view.composing) {
        close();
        return;
      }

      const matched = spec.rows(token.query);
      if (matched.length === 0) {
        close();
        if (spec.dismissOnNoMatch) view.dispatch(view.state.tr.setMeta(spec.key, DISMISS));
        return;
      }

      const wasOpen = open;
      const sameQuery = wasOpen && token.query === query;
      rows = matched;
      query = token.query;
      index = sameQuery ? Math.min(index, rows.length - 1) : 0;
      open = true;
      menu.root.removeAttribute('data-hidden');
      menu.render(rows, index, pick, choose);
      syncEditorAria();
      if (!wasOpen) {
        anchor = caretRect(view);
        scroller = scrollContainerOf(view.dom);
      }
      reposition();
    },

    handleKey(event): boolean {
      if (!open) return false;
      switch (event.key) {
        case 'ArrowDown':
          move(1);
          return true;
        case 'ArrowUp':
          move(-1);
          return true;
        case 'Home':
          move(-rows.length);
          return true;
        case 'End':
          move(rows.length);
          return true;
        case 'Enter':
          if (query.length === 0 && !spec.picksOnBareTrigger) return false;
          pick(index);
          return true;
        case 'Escape':
          // Stored in the document because a flag held here would reset on the next transaction.
          view.dispatch(view.state.tr.setMeta(spec.key, DISMISS));
          return true;
        default:
          return false;
      }
    },

    destroy(): void {
      document.removeEventListener('pointerdown', onOutsidePointer, true);
      window.removeEventListener('scroll', onViewportChange, true);
      window.removeEventListener('resize', onViewportChange);
      // Close before the menu is removed so the editor drops its links to the list.
      close();
      menu.destroy();
    },
  };
}

export function caretMenuPlugin<Row extends MenuRow>(spec: CaretMenuSpec<Row>): Plugin<CaretTrigger | null> {
  const controllers = new WeakMap<EditorView, MenuController>();

  return new Plugin<CaretTrigger | null>({
    key: spec.key,
    state: {
      init: () => null,
      apply: (tr, value, _oldState, newState) => nextTrigger(tr, value, newState, spec.key, spec.reader),
    },
    view(editorView) {
      const controller = createController(editorView, spec);
      const detach = spec.attach?.(editorView);
      controllers.set(editorView, controller);
      controller.sync();
      return {
        update(): void {
          controller.sync();
        },
        destroy(): void {
          controllers.delete(editorView);
          detach?.();
          controller.destroy();
        },
      };
    },
    props: {
      handleKeyDown(view, event) {
        return controllers.get(view)?.handleKey(event) ?? false;
      },
    },
  });
}
