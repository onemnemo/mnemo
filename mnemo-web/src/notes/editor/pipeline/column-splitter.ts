/**
 * The draggable divider that resizes a two-column split.
 *
 * A widget decoration between the two column DOM elements, not a realized
 * NodeView: a NodeView has a single contentDOM and both cells render into it in
 * order, so a splitter could not be injected between them there either. Only the
 * editable view mounts this (a reader has nothing to drag), which is why it lives
 * in `editorPlugins` and not on the read path.
 *
 * Dragging previews purely in the DOM, by writing the container's `--notes-split`
 * variable, and commits a single transaction on release. This ports the desktop's
 * live grid resize plus its Begin/Commit undo bracket: no per-move transaction
 * means the two-column is not re-rendered on every pixel, and one committed
 * `setNodeMarkup` is one undo step and one autosave, no matter how far the drag
 * travelled.
 *
 * The splitter is a focusable separator: the arrow keys move it, double-click resets it, and
 * Escape during a drag puts the split back.
 */

import { Plugin, PluginKey, type EditorState } from 'prosemirror-state';
import { Decoration, DecorationSet, type EditorView } from 'prosemirror-view';
import type { Node as PMNode } from 'prosemirror-model';
import { displaySplitRatio } from '../blocks/columns';
import { restoreTextSelection, suppressTextSelection } from '../../../lib/dnd/drag-select';
import { asOwnUndoStep } from '../history';
import { hasAttributeStep, spansToRebuild, staleIn } from './rebuild-spans';
import { useI18nStore } from '../../../i18n/store';
import { createTranslate } from '../../../i18n/translate';

/** Reads the active bundle at call time, so it follows a language change. */
function translate(key: string): string {
  return createTranslate(useI18nStore.getState().bundle)('NotesEditor', key);
}

const splitterKey = new PluginKey<DecorationSet>('notes-column-splitter');

/** The drag and the keys keep a lane at least a fifth wide. A stored ratio outside this is still read as it is. */
const MIN_RATIO = 0.2;
const MAX_RATIO = 0.8;
/** Ratios a drag is pulled onto, and how near it has to come. */
const SNAPS = [1 / 3, 0.5, 2 / 3];
const SNAP_PULL = 0.025;
const KEY_STEP = 0.05;
const KEY_STEP_FINE = 0.01;
/** A press that travels less than this many pixels is a click. */
const CLICK_SLOP = 3;

/** The stored ratio is the left lane's share; a splitter is held to a visible minimum on each side. */
export function clampRatio(ratio: number): number {
  return Math.min(MAX_RATIO, Math.max(MIN_RATIO, ratio));
}

/** A dragged ratio, clamped and pulled onto the halves and thirds. */
export function snapRatio(ratio: number): number {
  const clamped = clampRatio(ratio);
  for (const snap of SNAPS) if (Math.abs(clamped - snap) < SNAP_PULL) return snap;
  return clamped;
}

/** The share as the readout writes it: "60 / 40". */
function readoutText(ratio: number): string {
  const left = Math.round(ratio * 100);
  return `${String(left)} / ${String(100 - left)}`;
}

/** The two-column that owns a widget sitting at `pos`, with its own position. */
function twoColumnAt(state: EditorState, pos: number): { pos: number; node: PMNode } | null {
  const $pos = state.doc.resolve(pos);
  for (let depth = $pos.depth; depth >= 0; depth--) {
    const node = $pos.node(depth);
    if (node.type.name === 'twoColumn') return { pos: $pos.before(depth), node };
  }
  return null;
}

function buildSplitter(view: EditorView, getPos: () => number | undefined): HTMLElement {
  const el = document.createElement('div');
  el.className = 'notes-column-splitter';
  el.setAttribute('contenteditable', 'false');
  el.setAttribute('role', 'separator');
  el.setAttribute('aria-orientation', 'vertical');
  el.setAttribute('aria-valuemin', String(MIN_RATIO * 100));
  el.setAttribute('aria-valuemax', String(MAX_RATIO * 100));
  el.setAttribute('aria-label', translate('ColumnSplitter'));
  el.tabIndex = 0;
  const grip = document.createElement('div');
  grip.className = 'notes-column-splitter-grip';
  el.appendChild(grip);
  const readout = document.createElement('div');
  readout.className = 'notes-column-splitter-readout';
  readout.setAttribute('aria-hidden', 'true');
  el.appendChild(readout);

  let container: HTMLElement | null = null;
  let originalRatio = 0.5;
  let startX = 0;
  let moved = false;

  const current = (): { pos: number; node: PMNode } | null => {
    const pos = getPos();
    return pos == null ? null : twoColumnAt(view.state, pos);
  };

  const announce = (ratio: number): void => {
    el.setAttribute('aria-valuenow', String(Math.round(ratio * 100)));
    el.setAttribute('aria-valuetext', readoutText(ratio));
  };

  const commit = (tc: { pos: number; node: PMNode }, ratio: number): void => {
    // One committed step from the pre-change ratio to the new one, so a single undo restores it.
    const tr = view.state.tr.setNodeMarkup(tc.pos, undefined, { ...tc.node.attrs, splitRatio: ratio });
    view.dispatch(asOwnUndoStep(tr));
    announce(ratio);
  };

  const ratioAt = (clientX: number): number | null => {
    if (!container) return null;
    // The splitter's own lane is not shared out, so travel is measured against what is.
    const room = container.getBoundingClientRect().width - el.offsetWidth;
    if (room <= 1) return null;
    return snapRatio(originalRatio + (clientX - startX) / room);
  };

  const onMove = (event: PointerEvent) => {
    if (Math.abs(event.clientX - startX) >= CLICK_SLOP) moved = true;
    const ratio = ratioAt(event.clientX);
    // Preview only: the model is left alone until the drag commits, so nothing
    // re-renders and the drag stays smooth.
    if (ratio == null || !container) return;
    container.style.setProperty('--notes-split', String(ratio));
    readout.textContent = readoutText(ratio);
  };

  const stopTracking = () => {
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', onUp);
    window.removeEventListener('pointercancel', onCancel);
    window.removeEventListener('blur', onCancel);
    el.removeEventListener('lostpointercapture', onCancel);
    window.removeEventListener('keydown', onKey, true);
    el.classList.remove('is-dragging');
    container?.removeAttribute('data-resizing');
    restoreTextSelection();
  };

  // A cancelled pointer or Escape commits nothing, so the preview goes back to the start.
  const onCancel = () => {
    if (!el.classList.contains('is-dragging')) return;
    stopTracking();
    if (container) container.style.setProperty('--notes-split', String(originalRatio));
  };

  const onKey = (event: KeyboardEvent) => {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    event.stopPropagation();
    onCancel();
  };

  const onUp = (event: PointerEvent) => {
    stopTracking();
    if (Math.abs(event.clientX - startX) >= CLICK_SLOP) moved = true;
    const tc = current();
    if (!tc) return;
    const finalRatio = ratioAt(event.clientX) ?? originalRatio;
    // A click that never moved changes nothing, and the preview goes back to the stored split.
    if (!moved || finalRatio === originalRatio) {
      container?.style.setProperty('--notes-split', String(originalRatio));
      return;
    }
    commit(tc, finalRatio);
  };

  el.addEventListener('pointerdown', (event) => {
    const tc = current();
    if (!tc || event.button !== 0) return;
    event.preventDefault();
    container = el.closest('[data-two-column]');
    originalRatio = displaySplitRatio(Number(tc.node.attrs.splitRatio));
    startX = event.clientX;
    moved = false;
    readout.textContent = readoutText(originalRatio);
    el.classList.add('is-dragging');
    container?.setAttribute('data-resizing', '');
    // Nothing is selectable while the lanes reflow, and a range already across them stops showing.
    suppressTextSelection();
    const selection = window.getSelection();
    if (container && selection && !selection.isCollapsed && selection.getRangeAt(0).intersectsNode(container)) {
      selection.collapseToStart();
    }
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
    window.addEventListener('blur', onCancel);
    try {
      if (!el.hasPointerCapture(event.pointerId)) el.setPointerCapture(event.pointerId);
    } catch {
      // A synthetic press has no active pointer to capture.
    }
    el.addEventListener('lostpointercapture', onCancel);
    window.addEventListener('keydown', onKey, true);
  });

  el.addEventListener('dblclick', (event) => {
    event.preventDefault();
    const tc = current();
    if (!tc) return;
    if (displaySplitRatio(Number(tc.node.attrs.splitRatio)) !== 0.5) commit(tc, 0.5);
  });

  el.addEventListener('keydown', (event) => {
    const dir = event.key === 'ArrowLeft' ? -1 : event.key === 'ArrowRight' ? 1 : 0;
    if (dir === 0) return;
    const tc = current();
    if (!tc) return;
    event.preventDefault();
    const now = displaySplitRatio(Number(tc.node.attrs.splitRatio));
    const step = event.shiftKey ? KEY_STEP_FINE : KEY_STEP;
    // Rounded to a whole percent so repeated steps never drift off the readout.
    const next = clampRatio(Math.round((now + dir * step) * 100) / 100);
    // A stored ratio outside the clamp is left alone by a key that would only pull it back in.
    if (next !== now && (next - now) * dir > 0) commit(tc, next);
  });

  const refresh = (): void => {
    const tc = current();
    if (tc) announce(displaySplitRatio(Number(tc.node.attrs.splitRatio)));
  };
  el.addEventListener('focus', refresh);
  el.addEventListener('pointerenter', refresh);

  return el;
}

/**
 * A splitter widget between the columns of every two-column in the document. The
 * position math is the whole point of the pure function: after the container's
 * own line and the entire left cell, which is exactly the seam between the two
 * rendered `[data-column]` elements.
 */
export function columnSplitterDecorations(doc: PMNode, from = 0, to = doc.content.size): Decoration[] {
  const decos: Decoration[] = [];
  doc.nodesBetween(from, to, (node, pos) => {
    if (node.isTextblock || node.isLeaf) return false;
    if (node.type.name !== 'twoColumn') return true;
    const widgetPos = pos + 1 + node.child(0).nodeSize + node.child(1).nodeSize;
    const sid = String(node.attrs.sid ?? '');
    decos.push(
      Decoration.widget(widgetPos, (view, getPos) => buildSplitter(view, getPos), {
        // Keyed by identity, not position, so an edit above the split keeps its DOM and any drag in it.
        // ProseMirror only compares widget keys among one parent's children, so a split without a
        // short id yet can share one key with every other.
        key: sid ? `notes-column-splitter:${sid}` : 'notes-column-splitter',
        side: 0,
        ignoreSelection: true,
        // The widget owns its pointer and key events; the editor must not read them as input.
        stopEvent: () => true,
      }),
    );
    // Descend: a nested two-column gets its own splitter.
    return true;
  });
  return decos;
}

/** Maps the splitter set through each change and rebuilds it only in the top-level blocks the change touched. */
export function columnSplitterPlugin(): Plugin<DecorationSet> {
  return new Plugin<DecorationSet>({
    key: splitterKey,
    state: {
      init: (_config, state) =>
        DecorationSet.create(state.doc, columnSplitterDecorations(state.doc)),
      apply(tr, old, _oldState, newState) {
        if (!tr.docChanged) return old;
        if (hasAttributeStep(tr)) return DecorationSet.create(newState.doc, columnSplitterDecorations(newState.doc));
        let next = old.map(tr.mapping, newState.doc);
        for (const span of spansToRebuild(newState.doc, tr)) {
          next = next.remove(staleIn(next, span));
          next = next.add(newState.doc, columnSplitterDecorations(newState.doc, span.from, span.to));
        }
        return next;
      },
    },
    props: {
      decorations(this: Plugin<DecorationSet>, state: EditorState) {
        return this.getState(state);
      },
    },
  });
}
