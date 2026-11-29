import { Plugin, PluginKey, type EditorState } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';
import {
  EDITOR_COMMANDS,
  isCommandEnabled,
  type DirectCommand,
  type EditorCommand,
  type SwatchCommand,
} from '../commands/catalog';
import { canEditLink, isLinkActive } from '../marks/link-commands';
import { canTurnInto, isCurrentType, TURN_INTO_OPTIONS, type TurnIntoOption } from '../chrome/block-commands';
import { blockContext } from '../commands/caret-block';
import { convertBlockType } from '../commands/structure';
import { asOwnUndoStep } from '../history';
import { formatCount, pluralKeyFor } from '@/i18n/plural';
import { getIconMarkup } from '@/components/icon/icon-registry';
import { TEXT_SWATCHES, BACKGROUND_SWATCHES } from './palette';
import { placePopover, placeToolbar, type Rect } from '../floating/position';
import { anchorInContainer, scrollContainerOf } from '../floating/scroll-container';
import { createRovingFocus } from '../floating/roving-focus';
import { openTransientFocus, type TransientFocusScope } from '../focus';
import { createLinkPopover } from './link-popover';
import { linkPopoverFor, registerLinkPopover, unregisterLinkPopover } from './link-popover-registry';
import { liveChordMatches } from '../commands/live-chord';
import { BLOCK_ICONS, ROOT, buildBlockPopover, buildToolbarDom, type BlockItem, type ToolbarDom } from './toolbar-dom';
import { editorText } from '../editor-text';

// Alt keeps it off the browser's own F10 meaning.
const FOCUS_CHORD = 'F10';

// Comparing states cannot tell a deliberate selection from a remap so a counter is used.
const selectionSetCounter = new PluginKey<number>('mnemo-toolbar-selection-set');

// Hiding at once makes the toolbar blink when a selection reads empty for a frame.
const CLOSE_DELAY_MS = 80;

export interface FormattingToolbarOptions {
  readonly commands?: readonly EditorCommand[];
  readonly translate?: (key: string) => string;
  readonly closeDelayMs?: number;
  readonly blockType?: boolean;
}

type Panel = 'color' | 'block';

function measureAnchor(view: EditorView): Rect | null {
  try {
    const { from, to } = view.state.selection;
    const start = view.coordsAtPos(from);
    const end = view.coordsAtPos(to);
    return {
      top: Math.min(start.top, end.top),
      bottom: Math.max(start.bottom, end.bottom),
      left: Math.min(start.left, end.left),
      right: Math.max(start.right, end.right),
    };
  } catch {
    return null;
  }
}

// Matched here rather than bound by the keymap since the link chord opens UI.
const LINK_ACTION = 'editor.link';
const LINK_DEFAULT_CHORD = 'Primary+Shift+L';

function blocksInSelection(state: EditorState): number {
  let count = 0;
  state.doc.nodesBetween(state.selection.from, state.selection.to, (node) => {
    if (node.isTextblock) count++;
    return !node.isTextblock;
  });
  return count;
}

interface BlockReadout {
  readonly label: string;
  readonly icon: string;
  readonly option: TurnIntoOption | null;
  readonly enabled: boolean;
}

function readBlock(state: EditorState, translate: (key: string) => string): BlockReadout {
  const count = blocksInSelection(state);
  if (count > 1) {
    const key = pluralKeyFor(translate, 'BlockCount', count);
    return {
      label: translate(key).replace('{count}', formatCount(count)),
      icon: 'notes/text',
      option: null,
      enabled: false,
    };
  }
  const context = blockContext(state);
  const option = context ? (TURN_INTO_OPTIONS.find((o) => isCurrentType(context.block, o)) ?? null) : null;
  if (option) {
    return { label: translate(option.labelKey), icon: BLOCK_ICONS[option.id] ?? 'notes/text', option, enabled: true };
  }
  return {
    label: translate('Block'),
    icon: 'notes/text',
    option: null,
    enabled: context !== null && canTurnInto(context.block),
  };
}

export function formattingToolbarPlugin(options: FormattingToolbarOptions = {}): Plugin {
  const commands = options.commands ?? EDITOR_COMMANDS;
  const commandsById = new Map(commands.map((command) => [command.id, command] as const));
  const foreground = commandsById.get('editor.color.foreground') as SwatchCommand | undefined;
  const background = commandsById.get('editor.color.background') as SwatchCommand | undefined;
  const clearMarks = commandsById.get('editor.clearMarks') as DirectCommand | undefined;
  const translate = options.translate ?? editorText;
  const closeDelayMs = options.closeDelayMs ?? CLOSE_DELAY_MS;
  const withBlockType = options.blockType ?? true;
  const focusEntries = new WeakMap<EditorView, () => boolean>();

  return new Plugin({
    state: {
      init: () => 0,
      apply: (tr, count) => (tr.selectionSet ? count + 1 : count),
    },
    key: selectionSetCounter,
    view(editorView) {
      const dom: ToolbarDom = buildToolbarDom(commandsById, translate, withBlockType);
      document.body.appendChild(dom.root);
      const linkPopover = createLinkPopover(editorView, {
        onClose: () => {
          dom.root.removeAttribute('data-link-open');
        },
      });
      // Registered per view. The chord and the link card then reach the field the button opens.
      registerLinkPopover(editorView, linkPopover);

      let visible = false;
      let panel: Panel | null = null;
      // Set after an outside press since ProseMirror keeps its selection and the bubble would hang over the page.
      let dismissed = false;
      let selecting = false;
      let closeTimer: ReturnType<typeof setTimeout> | null = null;
      let focusScope: TransientFocusScope | null = null;
      let culled = false;

      const toolbarFocus = createRovingFocus(() => [dom.controls]);
      const paletteFocus = createRovingFocus(() => [
        dom.textCells.map((cell) => cell.el),
        dom.backgroundCells.map((cell) => cell.el),
      ]);
      let blockMenu: { popover: HTMLElement; items: BlockItem[] } | null = null;
      const blockFocus = createRovingFocus(() => (blockMenu?.items ?? []).map((item) => [item.el]));

      function holdsFocus(): boolean {
        return dom.root.contains(document.activeElement);
      }

      function panelElement(which: Panel): HTMLElement | null {
        return which === 'color' ? dom.popover : (blockMenu?.popover ?? null);
      }

      function triggerOf(which: Panel): HTMLButtonElement | null {
        return which === 'color' ? dom.colorButton : dom.blockButton;
      }

      let scroller: HTMLElement | null = null;
      let scrollerResolved = false;
      function noteScroller(view: EditorView): HTMLElement | null {
        if (!scrollerResolved) {
          scroller = scrollContainerOf(view.dom);
          scrollerResolved = true;
        }
        return scroller;
      }

      function cancelScheduledClose(): void {
        if (closeTimer === null) return;
        clearTimeout(closeTimer);
        closeTimer = null;
      }

      function closePanel(): void {
        if (!panel) return;
        const closing = panel;
        panel = null;
        const element = panelElement(closing);
        const trigger = triggerOf(closing);
        element?.setAttribute('data-hidden', '');
        trigger?.setAttribute('aria-expanded', 'false');
        if (element?.contains(document.activeElement)) trigger?.focus();
        if (closing === 'block') {
          blockMenu?.popover.remove();
          blockMenu = null;
        }
      }

      function positionPanel(): void {
        if (!panel) return;
        const element = panelElement(panel);
        const trigger = triggerOf(panel);
        if (!element || !trigger) return;
        const box = dom.root.getBoundingClientRect();
        const offset = trigger.offsetLeft;
        const anchor = { top: box.top, bottom: box.bottom, left: box.left + offset, right: box.right };
        const size = { width: element.offsetWidth, height: element.offsetHeight };
        const viewport = { width: window.innerWidth, height: window.innerHeight };
        const placement = placePopover(anchor, size, viewport);
        element.style.left = `${String(offset + placement.left)}px`;
        element.classList.toggle(
          panel === 'color' ? `${ROOT}-swatch-popover-above` : `${ROOT}-turn-popover-above`,
          placement.showAbove,
        );
      }

      function openBlockMenu(): void {
        const built = buildBlockPopover(translate);
        blockMenu = built;
        dom.root.appendChild(built.popover);
        for (const { el, option } of built.items) {
          el.addEventListener('click', () => {
            turnInto(option);
          });
        }
        updateBlockButton(editorView.state);
      }

      function turnInto(option: TurnIntoOption): void {
        const context = blockContext(editorView.state);
        const type = editorView.state.schema.nodes[option.nodeName] as
          | (typeof editorView.state.schema.nodes)[string]
          | undefined;
        if (context && type && !isCurrentType(context.block, option)) {
          const tr = convertBlockType(editorView.state.tr, context.blockPos, context.block, type, {
            attrs: option.attrs,
          });
          editorView.dispatch(asOwnUndoStep(tr));
        }
        closePanel();
      }

      function openPanel(which: Panel): void {
        if (panel === which) return;
        const trigger = triggerOf(which);
        if (!trigger) return;
        closePanel();
        linkPopover.close();
        if (which === 'block') openBlockMenu();
        const element = panelElement(which);
        if (!element) return;
        panel = which;
        element.removeAttribute('data-hidden');
        trigger.setAttribute('aria-expanded', 'true');
        positionPanel();
        const group = which === 'color' ? paletteFocus : blockFocus;
        group.reset();
        if (holdsFocus()) group.focus();
      }

      function hide(): void {
        cancelScheduledClose();
        if (!visible) return;
        const hadFocus = holdsFocus();
        visible = false;
        culled = false;
        dom.root.setAttribute('data-hidden', '');
        closePanel();
        linkPopover.close();
        toolbarFocus.reset();
        if (focusScope) {
          // Releases rather than restores since whatever emptied the selection already placed it.
          focusScope.release();
          focusScope = null;
          if (hadFocus) editorView.focus();
        }
      }

      function focusToolbar(): boolean {
        if (!visible || !toolbarFocus.focus()) return false;
        focusScope ??= openTransientFocus(editorView);
        return true;
      }

      function returnFocusToEditor(): void {
        const scope = focusScope;
        focusScope = null;
        toolbarFocus.reset();
        if (scope) scope.restore();
        else editorView.focus();
      }

      function scheduleHide(): void {
        if (!visible || closeTimer !== null) return;
        closeTimer = setTimeout(() => {
          closeTimer = null;
          hide();
        }, closeDelayMs);
      }

      function reposition(view: EditorView): void {
        const anchor = measureAnchor(view);
        if (anchor) {
          // Never culled while the keyboard is in the toolbar since display none would take focus with it.
          culled = !anchorInContainer(anchor, noteScroller(view)) && !holdsFocus();
          dom.root.toggleAttribute('data-hidden', culled);
          if (!culled) {
            const size = { width: dom.root.offsetWidth, height: dom.root.offsetHeight };
            const viewport = { width: window.innerWidth, height: window.innerHeight };
            const placement = placeToolbar(anchor, size, viewport);
            dom.root.style.top = `${String(placement.top)}px`;
            dom.root.style.left = `${String(placement.left)}px`;
            dom.root.classList.toggle(`${ROOT}-below`, !placement.showAbove);
          }
        }
        positionPanel();
      }

      function markSelected(el: HTMLButtonElement, selected: boolean): void {
        el.classList.toggle('is-selected', selected);
        el.setAttribute('aria-pressed', String(selected));
      }

      function updateBlockButton(state: EditorState): void {
        const { blockButton, blockLabel, blockIcon } = dom;
        if (!blockButton || !blockLabel || !blockIcon) return;
        const readout = readBlock(state, translate);
        if (blockLabel.textContent !== readout.label) blockLabel.textContent = readout.label;
        if (blockIcon.dataset.icon !== readout.icon) {
          blockIcon.dataset.icon = readout.icon;
          blockIcon.innerHTML = getIconMarkup(readout.icon) ?? '';
        }
        blockButton.disabled = !readout.enabled;
        blockButton.title = translate('TurnInto');
        for (const { el, option } of blockMenu?.items ?? []) {
          const current = readout.option?.id === option.id;
          el.classList.toggle('is-current', current);
          el.setAttribute('aria-checked', String(current));
        }
        if (!readout.enabled && panel === 'block') closePanel();
      }

      function updateActiveStates(view: EditorView): void {
        const { state } = view;
        for (const button of dom.buttons) {
          if (button.kind === 'link') {
            const active = isLinkActive(state);
            button.el.classList.toggle('is-active', active);
            button.el.setAttribute('aria-pressed', String(active));
            button.el.disabled = !canEditLink(state);
            continue;
          }
          const { el, command } = button;
          const active = command.isActive?.(state) ?? false;
          el.classList.toggle('is-active', active);
          if (command.isActive) el.setAttribute('aria-pressed', String(active));
          el.disabled = !isCommandEnabled(command, state);
        }

        const activeForeground = foreground?.activeToken(state) ?? null;
        for (const { el, cell } of dom.textCells) {
          markSelected(el, cell.token === activeForeground);
        }
        const activeBackground = background?.activeToken(state) ?? null;
        for (const { el, cell } of dom.backgroundCells) {
          markSelected(el, cell.token === activeBackground);
        }

        const swatch =
          TEXT_SWATCHES.find((cell) => cell.token === activeForeground && cell.cssVar) ??
          BACKGROUND_SWATCHES.find((cell) => cell.token === activeBackground && cell.cssVar);
        if (swatch?.cssVar) dom.colorButton.style.setProperty('--toolbar-color-bar', `var(${swatch.cssVar})`);
        else dom.colorButton.style.removeProperty('--toolbar-color-bar');
        dom.colorButton.disabled = !foreground || !isCommandEnabled(foreground, state);
        updateBlockButton(state);
        // Last so the tab stop ends on a control that is still enabled.
        toolbarFocus.sync();
      }

      function sync(view: EditorView, moved: boolean): void {
        // Nothing shows during a drag since the bubble would follow the pointer.
        if (selecting) return;
        if (dismissed) {
          hide();
          return;
        }
        if (view.state.selection.empty) {
          scheduleHide();
          return;
        }
        cancelScheduledClose();
        visible = true;
        dom.root.toggleAttribute('data-hidden', culled);
        updateActiveStates(view);
        if (moved) reposition(view);
      }

      for (const button of dom.buttons) {
        if (button.kind === 'link') {
          button.el.addEventListener('click', () => {
            closePanel();
            const box = dom.root.getBoundingClientRect();
            const anchor = { top: box.top, bottom: box.bottom, left: box.left, right: box.right };
            linkPopover.toggle(anchor, { inPlace: true });
            dom.root.toggleAttribute('data-link-open', linkPopover.isOpen());
          });
          continue;
        }
        const { el, command } = button;
        el.addEventListener('click', () => {
          command.run(editorView.state, editorView.dispatch, editorView);
        });
      }

      function togglePanel(which: Panel): void {
        if (panel === which) closePanel();
        else openPanel(which);
      }

      dom.colorButton.addEventListener('click', () => {
        togglePanel('color');
      });
      dom.blockButton?.addEventListener('click', () => {
        togglePanel('block');
      });

      if (foreground) {
        for (const { el, cell } of dom.textCells) {
          el.addEventListener('click', () => {
            const command = cell.token ? foreground.runWith(cell.token) : foreground.clear;
            command(editorView.state, editorView.dispatch, editorView);
            closePanel();
          });
        }
      }
      if (background) {
        for (const { el, cell } of dom.backgroundCells) {
          el.addEventListener('click', () => {
            const command = cell.token ? background.runWith(cell.token) : background.clear;
            command(editorView.state, editorView.dispatch, editorView);
            closePanel();
          });
        }
      }

      function onDocumentMouseDown(event: MouseEvent): void {
        const target = event.target as Node | null;
        if (!target) return;
        if (linkPopover.contains(target)) return;
        if (editorView.dom.contains(target)) {
          selecting = true;
          hide();
          return;
        }
        if (dom.colorButton.contains(target) || dom.blockButton?.contains(target)) return;
        if (panel) {
          if (panelElement(panel)?.contains(target)) return;
          closePanel();
          return;
        }
        if (dom.root.contains(target)) return;
        if (linkPopover.isOpen()) linkPopover.close();
        dismissed = true;
        // Released before hiding since hide must not refocus the editor at mousedown.
        focusScope?.release();
        focusScope = null;
        hide();
      }
      document.addEventListener('mousedown', onDocumentMouseDown, true);

      function onDocumentMouseUp(): void {
        if (!selecting) return;
        selecting = false;
        sync(editorView, true);
      }
      document.addEventListener('mouseup', onDocumentMouseUp, true);

      function onToolbarKeyDown(event: KeyboardEvent): void {
        if (event.defaultPrevented) return;
        if (event.key === 'Escape') {
          event.preventDefault();
          if (panel) closePanel();
          else returnFocusToEditor();
          return;
        }
        const inPanel = panel !== null && (panelElement(panel)?.contains(event.target as Node | null) ?? false);
        const group = inPanel ? (panel === 'color' ? paletteFocus : blockFocus) : toolbarFocus;
        if (group.handleKey(event)) event.preventDefault();
      }
      dom.root.addEventListener('keydown', onToolbarKeyDown);

      function onEditorKeyDown(event: KeyboardEvent): void {
        if (event.key !== 'Escape' || !panel || event.defaultPrevented) return;
        const trigger = triggerOf(panel);
        event.preventDefault();
        event.stopImmediatePropagation();
        focusScope ??= openTransientFocus(editorView);
        closePanel();
        trigger?.focus();
      }
      editorView.dom.addEventListener('keydown', onEditorKeyDown, true);

      function onToolbarFocusOut(event: FocusEvent): void {
        const next = event.relatedTarget as Node | null;
        if (next && dom.root.contains(next)) return;
        focusScope?.release();
        focusScope = null;
      }
      dom.root.addEventListener('focusout', onToolbarFocusOut);

      function onViewportChange(): void {
        if (visible) reposition(editorView);
      }
      window.addEventListener('scroll', onViewportChange, true);
      window.addEventListener('resize', onViewportChange);

      focusEntries.set(editorView, focusToolbar);
      sync(editorView, true);

      return {
        update(view, prevState): void {
          const selectionChanged = !view.state.selection.eq(prevState.selection);
          const docChanged = !view.state.doc.eq(prevState.doc);
          if (!selectionChanged && !docChanged) return;
          // Only a deliberate selection clears a dismissal so typing does not bring the bubble back.
          const moved =
            (selectionSetCounter.getState(view.state) ?? 0) >
            (selectionSetCounter.getState(prevState) ?? 0);
          if (moved) dismissed = false;
          sync(view, moved);
        },
        destroy(): void {
          cancelScheduledClose();
          window.removeEventListener('scroll', onViewportChange, true);
          window.removeEventListener('resize', onViewportChange);
          document.removeEventListener('mousedown', onDocumentMouseDown, true);
          document.removeEventListener('mouseup', onDocumentMouseUp, true);
          editorView.dom.removeEventListener('keydown', onEditorKeyDown, true);
          focusEntries.delete(editorView);
          unregisterLinkPopover(editorView);
          linkPopover.destroy();
          focusScope?.release();
          focusScope = null;
          dom.root.remove();
        },
      };
    },
    props: {
      handleKeyDown(view, event) {
        if (event.key === FOCUS_CHORD && event.altKey) {
          return focusEntries.get(view)?.() ?? false;
        }
        if (liveChordMatches(event, LINK_ACTION, LINK_DEFAULT_CHORD)) {
          const anchor = measureAnchor(view) ?? { top: 0, bottom: 0, left: 0, right: 0 };
          return linkPopoverFor(view)?.open(anchor) ?? false;
        }
        if (
          clearMarks?.defaultChord &&
          liveChordMatches(event, clearMarks.id, clearMarks.defaultChord) &&
          clearMarks.run(view.state, view.dispatch, view)
        ) {
          event.preventDefault();
          return true;
        }
        return false;
      },
    },
  });
}
