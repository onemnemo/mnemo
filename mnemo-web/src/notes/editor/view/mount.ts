import { EditorState } from 'prosemirror-state';
import { EditorView } from 'prosemirror-view';
import type { Node as PMNode } from 'prosemirror-model';
import { KEEPS_LOADING, type EditorHandle } from '../../authority/handle';

import type { BlockRegistry } from '../registry/build';
import type { EditorServices } from '../registry/types';
import { createViewHandle } from './handle';
import { attachWindowing } from '../windowing/controller';
import { liveStateOf } from '../windowing/live-plugin';
import { wrapForWindowing } from '../windowing/shell-views';
import { resolveServices, toNodeViews } from './nodeviews';
import { hideFromReactSelection } from './react-selection';
import { installTopLevelUpdate } from './top-level-update';
import { createScrollToSelection } from './scroll-to-selection';

const DEFAULT_CHUNK_THRESHOLD = 2000;
const DEFAULT_FIRST_CHUNK_SIZE = 40;
const DEFAULT_CHUNK_SIZE = 250;

// Shells are cheap to build. A windowed note therefore starts chunking later and appends in larger steps.
const WINDOWED_CHUNK_THRESHOLD = 300;
const WINDOWED_FIRST_CHUNK_SIZE = 120;
const WINDOWED_CHUNK_SIZE = 800;

// The first append waits for the first paint and later ones yield to input between slices.
function defaultSchedule(run: () => void, first: boolean): void {
  if (first && typeof requestAnimationFrame === 'function') requestAnimationFrame(() => setTimeout(run, 0));
  else setTimeout(run, 0);
}

export interface MountEditorOptions {
  readonly mount: HTMLElement;
  readonly state: EditorState;
  readonly registry: BlockRegistry;
  readonly services?: Partial<EditorServices>;
  readonly editable?: boolean;
  readonly chunkThreshold?: number;
  readonly firstChunkSize?: number;
  readonly chunkSize?: number;
  readonly schedule?: (run: () => void, first: boolean) => void;
  readonly reserveHeights?: boolean;
  /** Skips ProseMirror's ancestor walk while the caret is in view. Only for an editor inside the note scroller. */
  readonly inNoteScroller?: boolean;
}

function stateWithAppended(view: EditorView, nodes: readonly PMNode[]): EditorState {
  // Reads the live state so a stale append cannot drop an edit.
  const live = view.state;
  const tr = live.tr
    .insert(live.doc.content.size, nodes as PMNode[])
    .setMeta('addToHistory', false);
  return live.apply(tr);
}

// Uses updateState rather than dispatch so autosave does not fire.
function appendNodes(view: EditorView, nodes: readonly PMNode[]): void {
  view.updateState(stateWithAppended(view, nodes));
}

export interface MountedEditor {
  readonly view: EditorView;
  readonly handle: EditorHandle;
  readonly chunked: boolean;
  destroy(): void;
}

export function mountEditor(options: MountEditorOptions): MountedEditor {
  const services = resolveServices(options.services);
  const windowing = liveStateOf(options.state)?.ctx ?? null;
  const plainViews = toNodeViews(options.registry, services, { reserveHeights: options.reserveHeights });
  const nodeViews = windowing ? wrapForWindowing(plainViews, options.registry, windowing) : plainViews;

  const children: PMNode[] = [];
  options.state.doc.forEach((child) => children.push(child));

  const threshold = options.chunkThreshold ?? (windowing ? WINDOWED_CHUNK_THRESHOLD : DEFAULT_CHUNK_THRESHOLD);
  const chunking = children.length > threshold;
  const firstChunkSize = options.firstChunkSize ?? (windowing ? WINDOWED_FIRST_CHUNK_SIZE : DEFAULT_FIRST_CHUNK_SIZE);

  const initialState = chunking
    ? EditorState.create({
        schema: options.state.schema,
        doc: options.state.doc.type.create(null, children.slice(0, firstChunkSize)),
        plugins: options.state.plugins,
      })
    : options.state;

  const editable = options.editable ?? true;
  const view = new EditorView(options.mount, {
    state: initialState,
    nodeViews,
    editable: () => editable,
    handleScrollToSelection: options.inNoteScroller ? createScrollToSelection() : undefined,
    // Editable notes leave spellcheck unset so the user setting applies without a remount.
    attributes: editable ? {} : { spellcheck: 'false' },
  });
  installTopLevelUpdate(view);
  hideFromReactSelection(view.dom);
  const windowed = windowing ? attachWindowing(view, windowing) : null;
  const viewHandle = createViewHandle(view);

  let destroyed = false;
  let pending: PMNode[][] = [];
  let finalState: EditorState | null = null;

  function finishLoad(): void {
    if (pending.length === 0) return;
    const remaining = pending.flat();
    // Cleared first since a plugin view hook may re-enter here.
    pending = [];
    appendNodes(view, remaining);
  }

  const handle: EditorHandle = {
    get state() {
      finishLoad();
      return finalState ?? viewHandle.state;
    },
    apply(tr) {
      // Applied before the load finishes since ProseMirror rejects a stale base document.
      const applied = viewHandle.apply(tr);
      if (!tr.getMeta(KEEPS_LOADING)) finishLoad();
      return {
        get state() {
          finishLoad();
          return viewHandle.state;
        },
        transactions: applied.transactions,
      };
    },
    destroy(): void {
      // Outstanding blocks go into the kept state so a save after teardown has the whole note.
      if (pending.length > 0) finalState = stateWithAppended(view, pending.flat());
      pending = [];
      viewHandle.destroy();
    },
  };

  function onFirstTouch(): void {
    finishLoad();
  }

  if (chunking) {
    const chunkSize = options.chunkSize ?? (windowing ? WINDOWED_CHUNK_SIZE : DEFAULT_CHUNK_SIZE);
    const schedule = options.schedule ?? defaultSchedule;
    for (let i = firstChunkSize; i < children.length; i += chunkSize) {
      pending.push(children.slice(i, i + chunkSize));
    }

    // Runs before ProseMirror since a keystroke builds its transaction from view.state.
    view.dom.addEventListener('focus', onFirstTouch, true);
    view.dom.addEventListener('pointerdown', onFirstTouch, true);
    view.dom.addEventListener('keydown', onFirstTouch, true);

    const step = (): void => {
      if (destroyed) return;
      const chunk = pending.shift();
      if (!chunk) return;
      appendNodes(view, chunk);
      if (pending.length > 0) schedule(step, false);
    };
    schedule(step, true);
  }

  return {
    view,
    handle,
    chunked: chunking,
    destroy(): void {
      if (destroyed) return;
      destroyed = true;
      windowed?.destroy();
      view.dom.removeEventListener('focus', onFirstTouch, true);
      view.dom.removeEventListener('pointerdown', onFirstTouch, true);
      view.dom.removeEventListener('keydown', onFirstTouch, true);
      // Goes through the handle so view teardown has a single owner.
      handle.destroy();
    },
  };
}
