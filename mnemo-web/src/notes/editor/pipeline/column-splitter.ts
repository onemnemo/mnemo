import { Plugin, PluginKey, type EditorState } from 'prosemirror-state';
import { Decoration, DecorationSet, type EditorView } from 'prosemirror-view';
import type { Node as PMNode } from 'prosemirror-model';
import { displaySplitRatio } from '../blocks/columns';
import { restoreTextSelection, suppressTextSelection } from '@/lib/dnd/drag-select';
import { trackDrag } from '../floating/drag-gesture';
import { asOwnUndoStep } from '../history';
import { hasAttributeStep, spansToRebuild, staleIn } from './rebuild-spans';
import { editorText } from '../editor-text';

const splitterKey = new PluginKey<DecorationSet>('notes-column-splitter');

// Each lane keeps at least a fifth of the width. A stored ratio outside this is read as stored.
const MIN_RATIO = 0.2;
const MAX_RATIO = 0.8;
const SNAPS = [1 / 3, 0.5, 2 / 3];
const SNAP_PULL = 0.025;
const KEY_STEP = 0.05;
const KEY_STEP_FINE = 0.01;
// Pixels a press can travel and still count as a click.
const CLICK_SLOP = 3;

// The stored ratio is the left lane's share.
export function clampRatio(ratio: number): number {
  return Math.min(MAX_RATIO, Math.max(MIN_RATIO, ratio));
}

export function snapRatio(ratio: number): number {
  const clamped = clampRatio(ratio);
  for (const snap of SNAPS) if (Math.abs(clamped - snap) < SNAP_PULL) return snap;
  return clamped;
}

function readoutText(ratio: number): string {
  const left = Math.round(ratio * 100);
  return `${String(left)} / ${String(100 - left)}`;
}

function twoColumnAt(state: EditorState, pos: number): { pos: number; node: PMNode } | null {
  const $pos = state.doc.resolve(pos);
  for (let depth = $pos.depth; depth >= 0; depth--) {
    const node = $pos.node(depth);
    if (node.type.name === 'twoColumn') return { pos: $pos.before(depth), node };
  }
  return null;
}

// A drag previews through --notes-split and commits one transaction on release so one undo step covers it.
function buildSplitter(view: EditorView, getPos: () => number | undefined): HTMLElement {
  const el = document.createElement('div');
  el.className = 'notes-column-splitter';
  el.setAttribute('contenteditable', 'false');
  el.setAttribute('role', 'separator');
  el.setAttribute('aria-orientation', 'vertical');
  el.setAttribute('aria-valuemin', String(MIN_RATIO * 100));
  el.setAttribute('aria-valuemax', String(MAX_RATIO * 100));
  el.setAttribute('aria-label', editorText('ColumnSplitter'));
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
    // One committed step so a single undo restores the ratio.
    const tr = view.state.tr.setNodeMarkup(tc.pos, undefined, { ...tc.node.attrs, splitRatio: ratio });
    view.dispatch(asOwnUndoStep(tr));
    announce(ratio);
  };

  const ratioAt = (clientX: number): number | null => {
    if (!container) return null;
    // The splitter's own width is not shared out so travel is measured against the lanes.
    const room = container.getBoundingClientRect().width - el.offsetWidth;
    if (room <= 1) return null;
    return snapRatio(originalRatio + (clientX - startX) / room);
  };

  const onMove = (event: PointerEvent) => {
    if (Math.abs(event.clientX - startX) >= CLICK_SLOP) moved = true;
    const ratio = ratioAt(event.clientX);
    // The model changes on commit so nothing re-renders during the drag.
    if (ratio == null || !container) return;
    container.style.setProperty('--notes-split', String(ratio));
    readout.textContent = readoutText(ratio);
  };

  const finishDrag = () => {
    el.classList.remove('is-dragging');
    container?.removeAttribute('data-resizing');
    restoreTextSelection();
  };

  const abortDrag = () => {
    finishDrag();
    if (container) container.style.setProperty('--notes-split', String(originalRatio));
  };

  const endDrag = (event: PointerEvent) => {
    finishDrag();
    if (Math.abs(event.clientX - startX) >= CLICK_SLOP) moved = true;
    const tc = current();
    if (!tc) return;
    const finalRatio = ratioAt(event.clientX) ?? originalRatio;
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
    // Existing text selections across the lanes are cleared because text cannot be selected while they reflow.
    suppressTextSelection();
    const selection = window.getSelection();
    if (container && selection && !selection.isCollapsed && selection.getRangeAt(0).intersectsNode(container)) {
      selection.collapseToStart();
    }
    try {
      if (!el.hasPointerCapture(event.pointerId)) el.setPointerCapture(event.pointerId);
    } catch {
      // A synthetic press has no active pointer to capture.
    }
    trackDrag({ move: onMove, end: endDrag, abort: abortDrag, capturedBy: el });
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
    // A stored ratio outside the clamp stays put since a key would only pull it in.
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

// A NodeView has one contentDOM and cannot place a splitter between its cells.
export function columnSplitterDecorations(doc: PMNode, from = 0, to = doc.content.size): Decoration[] {
  const decos: Decoration[] = [];
  doc.nodesBetween(from, to, (node, pos) => {
    if (node.isTextblock || node.isLeaf) return false;
    if (node.type.name !== 'twoColumn') return true;
    const widgetPos = pos + 1 + node.child(0).nodeSize + node.child(1).nodeSize;
    const sid = String(node.attrs.sid ?? '');
    decos.push(
      Decoration.widget(widgetPos, (view, getPos) => buildSplitter(view, getPos), {
        // Keyed by sid so an edit above keeps the DOM and any drag.
        key: sid ? `notes-column-splitter:${sid}` : 'notes-column-splitter',
        side: 0,
        ignoreSelection: true,
        // The editor must not read the widget's pointer and key events as input.
        stopEvent: () => true,
      }),
    );
    return true;
  });
  return decos;
}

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
