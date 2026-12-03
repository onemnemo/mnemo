// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from 'vitest';
import { EditorState } from 'prosemirror-state';
import type { Node as PMNode } from 'prosemirror-model';
import { createDocumentMapper } from '../mapper/document';
import { editorSchema } from '../schema';
import { defaultTextStyle, type Block } from '../../model/types';
import { mountEditor } from './mount';
import { buildNoteEditState } from '../../edit/build-edit-state';
import { scaleFixture } from '../mapper/fixtures';
import { undo } from '../history';

const { schema, registry } = editorSchema();
const mapper = createDocumentMapper(schema, registry);

afterEach(() => {
  document.body.replaceChildren();
});

function container(): HTMLElement {
  const el = document.createElement('div');
  document.body.appendChild(el);
  return el;
}

function docOf(blocks: Block[]): PMNode {
  const result = mapper.toDoc(blocks);
  if (!result.ok) throw new Error(`quarantined: ${result.reason.message}`);
  return result.doc;
}

function textNote(text: string, sid = 's0001'): Block {
  return {
    id: `id-${sid}`,
    sid,
    type: 'Text',
    spans: [{ kind: 'text', text, style: { ...defaultTextStyle } }],
    payload: { kind: 'empty' },
    meta: {},
    order: 0,
    children: null,
  };
}

function equationNote(latex: string): Block {
  return {
    id: 'id-eq',
    sid: 's0002',
    type: 'Text',
    spans: [
      { kind: 'text', text: 'x', style: { ...defaultTextStyle } },
      { kind: 'equation', latex, style: { ...defaultTextStyle } },
    ],
    payload: { kind: 'empty' },
    meta: {},
    order: 0,
    children: null,
  };
}

function stateOf(blocks: Block[]): EditorState {
  return EditorState.create({ doc: docOf(blocks), schema });
}

describe('mountEditor lifecycle', () => {
  it('attaches exactly one editor to the mount', () => {
    const el = container();
    mountEditor({ mount: el, state: stateOf([textNote('hello')]), registry });
    expect(el.querySelectorAll('.ProseMirror')).toHaveLength(1);
    expect(el.textContent).toContain('hello');
  });

  it('destroy removes the editor from the DOM', () => {
    const el = container();
    const mounted = mountEditor({ mount: el, state: stateOf([textNote('bye')]), registry });
    mounted.destroy();
    expect(el.querySelector('.ProseMirror')).toBeNull();
  });

  it('a note switch leaves exactly one live editor, not two', () => {
    const el = container();
    const first = mountEditor({ mount: el, state: stateOf([textNote('one')]), registry });
    first.destroy();
    mountEditor({ mount: el, state: stateOf([textNote('two')]), registry });
    expect(el.querySelectorAll('.ProseMirror')).toHaveLength(1);
    expect(el.textContent).toContain('two');
    expect(el.textContent).not.toContain('one');
  });

  it('destroy is idempotent, the StrictMode double-invoke never double-frees', () => {
    const el = container();
    const mounted = mountEditor({ mount: el, state: stateOf([textNote('x')]), registry });
    mounted.destroy();
    expect(() => mounted.destroy()).not.toThrow();
    expect(el.querySelector('.ProseMirror')).toBeNull();
  });

  it('renders a registered realized view through the adapter', () => {
    const el = container();
    mountEditor({ mount: el, state: stateOf([equationNote('a^2')]), registry });
    expect(el.querySelector('.notes-equation')).not.toBeNull();
  });

  it('the handle reads the live view state', () => {
    const el = container();
    const mounted = mountEditor({ mount: el, state: stateOf([textNote('live')]), registry });
    expect(mounted.handle.state).toBe(mounted.view.state);
  });
});

describe('native spellcheck', () => {
  it('leaves an editable note to inherit the container settings', () => {
    const el = container();
    mountEditor({ mount: el, state: stateOf([textNote('teh')]), registry, editable: true });
    expect(el.querySelector('.ProseMirror')!.getAttribute('spellcheck')).toBeNull();
  });

  it('turns the checker off for a read-only note', () => {
    const el = container();
    mountEditor({ mount: el, state: stateOf([textNote('teh')]), registry, editable: false });
    expect(el.querySelector('.ProseMirror')!.getAttribute('spellcheck')).toBe('false');
  });
});

describe('chunked mount for large notes', () => {
  function editState(count: number) {
    const built = buildNoteEditState(scaleFixture(count).blocks);
    if (!built.ok) throw new Error('fixture failed to build');
    return built;
  }

  function stepQueue() {
    const queued: (() => void)[] = [];
    return {
      schedule: (run: () => void) => queued.push(run),
      runNext(): void {
        const run = queued.shift();
        if (!run) throw new Error('nothing was scheduled');
        run();
      },
      get pending(): number {
        return queued.length;
      },
    };
  }

  it('mounts a note under the threshold exactly as before, with nothing scheduled', () => {
    const el = container();
    const built = editState(20);
    const schedule = vi.fn();
    const mounted = mountEditor({
      mount: el,
      state: built.state,
      registry: built.registry,
      chunkThreshold: 2000,
      schedule,
    });
    expect(schedule).not.toHaveBeenCalled();
    expect(mounted.view.state.doc.childCount).toBe(20);
  });

  it('mounts only the first chunk synchronously, then grows one scheduled step at a time', () => {
    const el = container();
    const built = editState(12);
    const q = stepQueue();
    const mounted = mountEditor({
      mount: el,
      state: built.state,
      registry: built.registry,
      chunkThreshold: 5,
      firstChunkSize: 3,
      chunkSize: 4,
      schedule: q.schedule,
    });

    expect(mounted.view.state.doc.childCount).toBe(3);
    expect(q.pending).toBe(1);

    q.runNext();
    expect(mounted.view.state.doc.childCount).toBe(7);
    expect(q.pending).toBe(1);

    q.runNext();
    expect(mounted.view.state.doc.childCount).toBe(11);
    expect(q.pending).toBe(1);

    q.runNext();
    expect(mounted.view.state.doc.childCount).toBe(12);
    expect(q.pending).toBe(0);
  });

  it('does not let the load populate the undo stack', () => {
    const el = container();
    const built = editState(12);
    const q = stepQueue();
    const mounted = mountEditor({
      mount: el,
      state: built.state,
      registry: built.registry,
      chunkThreshold: 5,
      firstChunkSize: 3,
      chunkSize: 4,
      schedule: q.schedule,
    });
    while (q.pending > 0) q.runNext();

    expect(mounted.view.state.doc.childCount).toBe(12);
    expect(undo(mounted.view.state)).toBe(false);
  });

  it('does not clobber a user edit made to the mounted prefix while the rest streams in', () => {
    const el = container();
    const built = editState(10);
    const q = stepQueue();
    const mounted = mountEditor({
      mount: el,
      state: built.state,
      registry: built.registry,
      chunkThreshold: 3,
      firstChunkSize: 3,
      chunkSize: 3,
      schedule: q.schedule,
    });
    expect(mounted.view.state.doc.childCount).toBe(3);

    mounted.view.dispatch(mounted.view.state.tr.insertText('!', 2));
    expect(mounted.view.state.doc.textBetween(0, mounted.view.state.doc.child(0).nodeSize)).toContain('!');

    while (q.pending > 0) q.runNext();

    expect(mounted.view.state.doc.childCount).toBe(10);
    expect(mounted.view.state.doc.textBetween(0, mounted.view.state.doc.child(0).nodeSize)).toContain('!');
  });

  it('never lets the handle report a document that is still only half loaded', () => {
    const el = container();
    const built = editState(10);
    const q = stepQueue();
    const mounted = mountEditor({
      mount: el,
      state: built.state,
      registry: built.registry,
      chunkThreshold: 3,
      firstChunkSize: 3,
      chunkSize: 3,
      schedule: q.schedule,
    });

    expect(mounted.view.state.doc.childCount).toBe(3);
    expect(mounted.handle.state.doc.childCount).toBe(10);
  });

  it('an edit through the handle lands on the whole document, not the loaded part', () => {
    const el = container();
    const built = editState(10);
    const q = stepQueue();
    const mounted = mountEditor({
      mount: el,
      state: built.state,
      registry: built.registry,
      chunkThreshold: 3,
      firstChunkSize: 3,
      chunkSize: 3,
      schedule: q.schedule,
    });

    mounted.handle.apply(mounted.handle.state.tr.insertText('!', 2));
    expect(mounted.handle.state.doc.childCount).toBe(10);
    expect(mounted.handle.state.doc.child(0).textContent).toContain('!');
  });

  it('accepts an edit built against the loaded prefix, having never been read through the handle', () => {
    const el = container();
    const built = editState(10);
    const q = stepQueue();
    const mounted = mountEditor({
      mount: el,
      state: built.state,
      registry: built.registry,
      chunkThreshold: 3,
      firstChunkSize: 3,
      chunkSize: 3,
      schedule: q.schedule,
    });
    expect(mounted.view.state.doc.childCount).toBe(3);

    const applied = mounted.handle.apply(mounted.view.state.tr.insertText('!', 2));

    expect(applied.state.doc.childCount).toBe(10);
    expect(mounted.handle.state.doc.childCount).toBe(10);
    expect(mounted.handle.state.doc.child(0).textContent).toContain('!');

    while (q.pending > 0) q.runNext();
    expect(mounted.view.state.doc.childCount).toBe(10);
  });

  it('still reads the whole document out of the handle after a teardown mid-load', () => {
    const el = container();
    const built = editState(10);
    const q = stepQueue();
    const mounted = mountEditor({
      mount: el,
      state: built.state,
      registry: built.registry,
      chunkThreshold: 3,
      firstChunkSize: 3,
      chunkSize: 3,
      schedule: q.schedule,
    });
    expect(mounted.view.state.doc.childCount).toBe(3);

    mounted.destroy();

    expect(mounted.handle.state.doc.childCount).toBe(10);
    expect(mounted.view.state.doc.childCount).toBe(3);
  });

  it('touching the editor finishes the load before any keystroke can build a transaction', () => {
    const el = container();
    const built = editState(10);
    const q = stepQueue();
    const mounted = mountEditor({
      mount: el,
      state: built.state,
      registry: built.registry,
      chunkThreshold: 3,
      firstChunkSize: 3,
      chunkSize: 3,
      schedule: q.schedule,
    });
    expect(mounted.view.state.doc.childCount).toBe(3);

    mounted.view.dom.dispatchEvent(new Event('focus'));
    expect(mounted.view.state.doc.childCount).toBe(10);

    while (q.pending > 0) q.runNext();
    expect(mounted.view.state.doc.childCount).toBe(10);
  });

  it('stops scheduling further chunks once destroyed mid-load', () => {
    const el = container();
    const built = editState(10);
    const q = stepQueue();
    const mounted = mountEditor({
      mount: el,
      state: built.state,
      registry: built.registry,
      chunkThreshold: 3,
      firstChunkSize: 3,
      chunkSize: 3,
      schedule: q.schedule,
    });

    expect(q.pending).toBe(1);
    mounted.destroy();
    expect(() => q.runNext()).not.toThrow();
    expect(q.pending).toBe(0);
  });

  it('marks only the first append as waiting for paint', () => {
    const built = editState(10);
    const flags: boolean[] = [];
    const queued: (() => void)[] = [];
    mountEditor({
      mount: container(),
      state: built.state,
      registry: built.registry,
      chunkThreshold: 3,
      firstChunkSize: 3,
      chunkSize: 3,
      schedule: (run, first) => {
        flags.push(first);
        queued.push(run);
      },
    });
    while (queued.length > 0) queued.shift()!();

    expect(flags).toEqual([true, false, false]);
  });

  it('holds the first append back until a frame has passed', () => {
    vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'setTimeout'] });
    try {
      const built = editState(10);
      const mounted = mountEditor({
        mount: container(),
        state: built.state,
        registry: built.registry,
        chunkThreshold: 3,
        firstChunkSize: 3,
        chunkSize: 3,
      });

      vi.advanceTimersByTime(0);
      expect(mounted.view.state.doc.childCount).toBe(3);

      vi.advanceTimersByTime(20);
      expect(mounted.view.state.doc.childCount).toBe(10);
    } finally {
      vi.useRealTimers();
    }
  });
});
