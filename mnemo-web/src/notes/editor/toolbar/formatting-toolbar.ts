/**
 * The floating inline formatting toolbar, ported from the desktop's
 * `InlineFormattingToolbar`.
 *
 * A ProseMirror plugin rather than a React component: `Plugin.view()` runs on
 * every state change, including the raw `updateState` the chunked mount uses,
 * so there is no dispatch wrapping and no effect ordering to get right.
 *
 * Buttons and their highlights both read the command catalog, so a button
 * cannot disagree with what its own shortcut does.
 *
 * The desktop toolbar is `Focusable="False"`, so nothing here has a keyboard
 * story to port. It gets one anyway: Alt+F10 moves into it, the arrows walk it,
 * and Escape hands the caret back where it was. A control that only a pointer
 * can reach is a control some people do not have.
 */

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
import { formatCount, pluralKey } from '@/i18n/plural';
import { getIconMarkup } from '../../../components/icon/icon-registry';
import { useI18nStore } from '../../../i18n/store';
import { createTranslate } from '../../../i18n/translate';
import { TEXT_SWATCHES, BACKGROUND_SWATCHES } from './palette';
import { placePopover, placeToolbar, type Rect } from '../floating/position';
import { anchorInContainer, scrollContainerOf } from '../floating/scroll-container';
import { createRovingFocus } from '../floating/roving-focus';
import { openTransientFocus, type TransientFocusScope } from '../focus';
import { createLinkPopover } from './link-popover';
import { linkPopoverFor, registerLinkPopover, unregisterLinkPopover } from './link-popover-registry';
import { liveChordMatches } from './live-chord';
import { BLOCK_ICONS, ROOT, buildBlockPopover, buildToolbarDom, type BlockItem, type ToolbarDom } from './toolbar-dom';

/**
 * The chord that moves focus into the toolbar, as CKEditor and TinyMCE have
 * both spelled it for years. Alt is what keeps it off F10's own browser
 * meaning, and an editor user who knows the convention already knows this.
 */
const FOCUS_CHORD = 'F10';

/**
 * Counts transactions that set the selection deliberately rather than having
 * it remapped underneath them.
 *
 * Comparing two states cannot tell those apart, since typing shifts every
 * position after the caret and a selection nobody touched still fails `.eq()`.
 * Only the transaction knows, via `selectionSet`. A counter rather than a flag
 * because several transactions can land between two `update` calls.
 */
const selectionSetCounter = new PluginKey<number>('mnemo-toolbar-selection-set');

/**
 * How long an emptied selection is given to come back before the toolbar goes
 * away. Ports the desktop's 80ms close debounce: a selection can be empty for a
 * frame in the middle of an interaction, and hiding on the first empty report
 * makes the bubble blink.
 */
const CLOSE_DELAY_MS = 80;

export interface FormattingToolbarOptions {
  readonly commands?: readonly EditorCommand[];
  /**
   * Resolves a `NotesEditor` key to its label. Injected rather than imported
   * so the plugin stays free of the store, and so a test can assert on stable
   * keys instead of on whatever the shipped bundle currently says.
   */
  readonly translate?: (key: string) => string;
  /** Overridable so a test can prove the delay rather than wait it out. */
  readonly closeDelayMs?: number;
  /**
   * Whether the row opens with the block type button. On for the note editor. A mindmap label is
   * one line of runs with no blocks to turn into one another, so it leaves it off.
   */
  readonly blockType?: boolean;
}

type Panel = 'color' | 'block';

/**
 * The selection's screen rect, or null when it cannot be measured: a reshaped
 * document, or an environment with no layout engine. Callers skip
 * repositioning rather than crash, leaving the toolbar where it was.
 */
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

/** Reads the active bundle at call time, so it follows a language change. */
function defaultTranslate(key: string): string {
  return createTranslate(useI18nStore.getState().bundle)('NotesEditor', key);
}

const isMac = typeof navigator !== 'undefined' && /Mac|iP(hone|[oa]d)/.test(navigator.platform);

/**
 * The desktop's `editor.link` chord (`Primary+Shift+L` in
 * `EditorKeybindManifest.Chords`), matched by hand rather than through
 * `editorKeymap`'s catalog-driven binding: this command opens UI, which is
 * exactly what a catalog `run` must not do, `isCommandEnabled` dry-runs every
 * entry with no `dispatch` on every selection change. `Mod` follows
 * `prosemirror-keymap`'s own reading of it, Cmd on Mac, Ctrl elsewhere.
 */
function isLinkChord(event: KeyboardEvent): boolean {
  const mod = isMac ? event.metaKey : event.ctrlKey;
  return mod && event.shiftKey && event.key.toLowerCase() === 'l';
}

/** How many text lines the selection touches, which is how many blocks it covers. */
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

/** What the block type button says about the selection: one block's type, or how many blocks. */
function readBlock(state: EditorState, translate: (key: string) => string): BlockReadout {
  const count = blocksInSelection(state);
  if (count > 1) {
    const key = pluralKey({ one: 'BlockCountOne', many: 'BlockCountMany' }, count);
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

/** The plugin to include in a note's editable `EditorState` plugins. */
export function formattingToolbarPlugin(options: FormattingToolbarOptions = {}): Plugin {
  const commands = options.commands ?? EDITOR_COMMANDS;
  const commandsById = new Map(commands.map((command) => [command.id, command] as const));
  const foreground = commandsById.get('editor.color.foreground') as SwatchCommand | undefined;
  const background = commandsById.get('editor.color.background') as SwatchCommand | undefined;
  const clearMarks = commandsById.get('editor.clearMarks') as DirectCommand | undefined;
  const translate = options.translate ?? defaultTranslate;
  const closeDelayMs = options.closeDelayMs ?? CLOSE_DELAY_MS;
  const withBlockType = options.blockType ?? true;
  // Keyed by view rather than captured: one plugin instance can be reached from
  // more than one view, and the toolbar to focus is the one this view owns.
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
      // Published per view rather than captured here: the chord below and the
      // link card both have to reach the same field the button opens, and one
      // plugin instance can be reached from more than one view.
      registerLinkPopover(editorView, linkPopover);

      let visible = false;
      let panel: Panel | null = null;
      // ProseMirror keeps its selection when focus leaves, so without this the
      // bubble would hang over the page after the user has moved on. Cleared
      // by the next deliberate selection change.
      let dismissed = false;
      // True between a press inside the editor and its release: the selection
      // is being dragged out and every intermediate state is noise.
      let selecting = false;
      let closeTimer: ReturnType<typeof setTimeout> | null = null;
      // Non-null exactly while the keyboard is driving the toolbar. It holds the
      // selection to hand back, so Escape returns the caret rather than leaving
      // it wherever the document happens to have moved it.
      let focusScope: TransientFocusScope | null = null;
      // The selection is off the note's scroll box, so there is nothing on
      // screen to point at. Decided in `reposition` and re-applied by `sync`,
      // which shows the toolbar again without necessarily re-measuring.
      let culled = false;

      // The toolbar is a row, the colour panel a grid of two and the block
      // list a column. All read their controls live, because which ones are
      // available moves with the caret.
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

      /**
       * The box the selection has to stay inside to be worth pointing at.
       *
       * Resolved on first use and kept, since walking the ancestors reads
       * computed style and this is asked on every scroll frame. The editable
       * root does not move between scrollers for the life of one view.
       */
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
        // Focus cannot stay on a cell that is no longer drawn; it goes back to
        // the control that opened the panel, never out of the toolbar.
        if (element?.contains(document.activeElement)) trigger?.focus();
        if (closing === 'block') {
          blockMenu?.popover.remove();
          blockMenu = null;
        }
      }

      /**
       * Keeps the open panel on screen, under its own button. Measured only
       * while it is showing: a hidden panel is `display: none`, and placing
       * against nothing gives the answer for a panel with no size.
       */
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
        // Only when the keyboard opened it. A click already left focus in the
        // document on purpose, and pulling it into the panel would take the
        // caret away from a user who never asked to leave the text.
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
          // Whatever emptied the selection has already put it where it wants
          // it, so the scope stands down rather than restoring the old one.
          focusScope.release();
          focusScope = null;
          if (hadFocus) editorView.focus();
        }
      }

      /** Moves the keyboard into the toolbar, capturing what to hand back. */
      function focusToolbar(): boolean {
        if (!visible || !toolbarFocus.focus()) return false;
        focusScope ??= openTransientFocus(editorView);
        return true;
      }

      /** Escape's answer: the caret goes back exactly where it was. */
      function returnFocusToEditor(): void {
        const scope = focusScope;
        focusScope = null;
        toolbarFocus.reset();
        if (scope) scope.restore();
        else editorView.focus();
      }

      /**
       * Hides once the selection has been empty for {@link CLOSE_DELAY_MS},
       * rather than the moment it first reads empty.
       *
       * A selection can be momentarily empty in the middle of an interaction
       * the user experiences as continuous, and hiding on the first such report
       * makes the bubble blink. Any range arriving before the timer fires
       * cancels it, so the common case costs nothing.
       */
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
          // Placement clamps a stray anchor back inside the window rather than
          // dropping it, which is right for a bubble whose text is on screen and
          // wrong for one whose text is not: the selection scrolls out of the
          // note and the bubble parks against the window edge over the app's own
          // chrome, pointing at a line nobody can see. So the cull is decided
          // here, against the box the note actually scrolls in, before the
          // placement is asked. Never while the keyboard is in the toolbar,
          // which hides with `display: none` and would take focus with it.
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
        // Outside that, because the panel hangs off the toolbar rather than
        // off the text: it has to be placed again whenever the toolbar moves or
        // the window changes size under it, and it needs no anchor to do so.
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

        // The button carries the colour in force as a bar under its "A", the text
        // colour first and the background when there is no text colour.
        const swatch =
          TEXT_SWATCHES.find((cell) => cell.token === activeForeground && cell.cssVar) ??
          BACKGROUND_SWATCHES.find((cell) => cell.token === activeBackground && cell.cssVar);
        if (swatch?.cssVar) dom.colorButton.style.setProperty('--toolbar-color-bar', `var(${swatch.cssVar})`);
        else dom.colorButton.style.removeProperty('--toolbar-color-bar');
        dom.colorButton.disabled = !foreground || !isCommandEnabled(foreground, state);
        updateBlockButton(state);
        // Last, so the single tab stop lands on a control that is still
        // available after this pass decided which ones are.
        toolbarFocus.sync();
      }

      /**
       * The one place visibility is decided. `moved` is false when the document
       * changed under an unchanged selection: readouts still need recomputing
       * because the marks changed, but the anchor did not move, and measuring
       * on every keystroke is exactly the cost this editor avoids.
       */
      function sync(view: EditorView, moved: boolean): void {
        // Nothing happens mid-drag. The selection is still being drawn, so
        // showing now means a bubble that appears after one character and then
        // chases the pointer across the text being selected.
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

      // Buttons run their command against the live view, using the same
      // dry-run/dispatch split as every other command surface. The link
      // button has no command of its own to run. A click turns the toolbar
      // into the address field in its place.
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

      /**
       * One press dismisses one layer. A press outside an open panel closes
       * just that panel; only a press with no panel open reaches the toolbar
       * itself. The link field is its own layer above all of this: a press
       * inside it is left alone, and a press outside it while it is open
       * closes only the field, the same one-layer-per-press rule.
       */
      function onDocumentMouseDown(event: MouseEvent): void {
        const target = event.target as Node | null;
        if (!target) return;
        if (linkPopover.contains(target)) return;
        if (editorView.dom.contains(target)) {
          // A press in the document is the start of a selection gesture, even
          // if it turns out to be a plain click. Whatever the toolbar was
          // pointing at is about to stop being the selection, so it goes away
          // now and comes back once the gesture finishes.
          selecting = true;
          hide();
          return;
        }
        // A panel's own button owns its toggle, so its click handler answers.
        if (dom.colorButton.contains(target) || dom.blockButton?.contains(target)) return;
        if (panel) {
          if (panelElement(panel)?.contains(target)) return;
          closePanel();
          return;
        }
        if (dom.root.contains(target)) return;
        // A genuinely external press: it is already claiming focus for
        // itself, so the field is dismissed without fighting that press's
        // own destination (`close` restores the selection but does not
        // refocus the editor).
        if (linkPopover.isOpen()) linkPopover.close();
        dismissed = true;
        // Stood down before hiding, because at mousedown the press has not
        // taken focus yet: leaving the scope alive would let `hide` pull focus
        // into the editor behind whatever the user just clicked.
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

      /**
       * One press stands down one layer, the same rule the mouse follows: with
       * a panel open Escape closes just the panel, and only then does it
       * reach the toolbar and give the caret back.
       */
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

      // A panel opened by a click closes on Escape from the text, keeping the selection.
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

      /**
       * Focus left by a route the toolbar does not own, a Tab or a click
       * somewhere else. The selection is wherever that route put it, so the
       * scope stands down instead of dragging it back.
       */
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
          // Deliberately set, not merely remapped by an edit somewhere before
          // it. Only the first is the user engaging with the document again,
          // and only that retires an earlier dismissal: typing must not put
          // back a bubble the user has already waved away.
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
          // Never restored: the view is going away, and there is no document
          // left to put a selection back into.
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
        if (isLinkChord(event)) {
          // A bare caret has `from === to`, and `measureAnchor` handles that
          // the same as any other selection; the fallback is only for the
          // environments it already returns null for.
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
