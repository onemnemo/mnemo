// @vitest-environment jsdom

/**
 * The database block's node view in a real editor: the island mounts through the portal layer in an
 * editable and a read-only view, ProseMirror leaves the island's own DOM work alone, and a mount with
 * nothing to draw from keeps the neutral line.
 */

import { act, StrictMode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { NodeSelection } from 'prosemirror-state';
import { EditorView } from 'prosemirror-view';
import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';

import { useI18nStore } from '@/i18n/store';

import { buildNoteEditState } from '../../edit/build-edit-state';
import { block, span } from '../mapper/fixtures';
import type { DatabaseReadServices } from '../registry/types';
import { NodeViewPortals } from '../view/NodeViewPortal';
import { resolveServices, toNodeViews } from '../view/nodeviews';
import { createPortalRegistry } from '../view/portal-registry';
import { databaseBlockView } from './database';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let view: EditorView | null = null;

beforeAll(() => {
  (document as Document & { elementFromPoint: () => Element | null }).elementFromPoint = () => null;
});

beforeEach(() => {
  useI18nStore.setState({
    language: 'en',
    bundle: {
      NotesEditor: {
        Database: 'Database',
        DatabaseNameColumn: 'Name',
        DatabaseRowUntitled: 'Untitled',
        DatabaseViews: 'Views',
        DatabaseViewUntitled: 'Untitled view',
        DatabaseViewTable: 'Table',
        DatabaseViewBoard: 'Board',
        DatabaseLayoutNote: 'Layout note',
      },
    },
  });
});

afterEach(() => {
  if (root) act(() => root?.unmount());
  root = null;
  view?.destroy();
  view = null;
  document.body.replaceChildren();
  useI18nStore.setState({ bundle: {} });
});

const TWO_VIEWS = [
  { id: 'v1', name: 'All', layout: 'table' },
  { id: 'v2', name: 'Shelf', layout: 'board' },
];

function reads(views = TWO_VIEWS): DatabaseReadServices & { gets: number } {
  const counter = { gets: 0 };
  return Object.assign(counter, {
    get: () => {
      counter.gets += 1;
      return Promise.resolve({
        id: 'db-1',
        title: 'Reading list',
        placement: 'inline',
        views,
      });
    },
    firstRows: () => Promise.resolve({ rows: [{ noteId: 'r1', title: 'Dune' }], total: 1 }),
    subscribe: () => () => {},
  });
}

async function mount(options: { editable: boolean; databases?: DatabaseReadServices; withPortals?: boolean }) {
  const built = buildNoteEditState([
    block('Text', [span('before')]),
    block('Database', [span('')], { kind: 'database', databaseId: 'db-1' }),
  ]);
  if (!built.ok) throw new Error('fixture did not build');

  const portals = createPortalRegistry();
  const services = resolveServices({
    databases: options.databases,
    portals: options.withPortals === false ? undefined : portals,
  });

  const portalHost = document.createElement('div');
  document.body.appendChild(portalHost);
  root = createRoot(portalHost);
  await act(async () => root!.render(<StrictMode><NodeViewPortals registry={portals} /></StrictMode>));

  const editorHost = document.createElement('div');
  document.body.appendChild(editorHost);
  const nodeViews = toNodeViews(built.registry, services);
  const makeDatabaseView = nodeViews.database;
  const constructions = { database: 0 };
  view = new EditorView(editorHost, {
    state: built.state,
    editable: () => options.editable,
    nodeViews: {
      ...nodeViews,
      database: (...args: Parameters<typeof makeDatabaseView>) => {
        constructions.database += 1;
        return makeDatabaseView(...args);
      },
    },
  });
  await act(async () => {
    await Promise.resolve();
  });
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
  return { view: view!, portals, constructions };
}

function blockDom(): HTMLElement {
  return document.querySelector<HTMLElement>('.notes-database-block')!;
}

describe('the database block in an editor', () => {
  it('draws the database inside an editable note', async () => {
    await mount({ editable: true, databases: reads() });
    expect(blockDom().getAttribute('data-database-island')).toBe('');
    expect(blockDom().querySelector('thead th')?.textContent).toBe('Name');
    expect(blockDom().querySelector('tbody td')?.textContent).toBe('Dune');
    expect(blockDom().getAttribute('contenteditable')).toBe('false');
  });

  it('draws the same database in a read-only note', async () => {
    await mount({ editable: false, databases: reads() });
    expect(blockDom().querySelector('tbody td')?.textContent).toBe('Dune');
  });

  it('keeps the neutral line when no database services are mounted', async () => {
    await mount({ editable: true });
    expect(blockDom().textContent).toBe('Database');
    expect(blockDom().hasAttribute('data-database-island')).toBe(false);
  });

  it('keeps the neutral line when there is no portal layer to draw into', async () => {
    await mount({ editable: true, databases: reads(), withPortals: false });
    expect(blockDom().textContent).toBe('Database');
  });

  it('does not rebuild the node view when the island renders or reads again', async () => {
    const services = reads();
    const { constructions } = await mount({ editable: true, databases: services });
    const first = blockDom();
    const cell = first.querySelector('tbody td');

    // Let ProseMirror's own observer see everything the island has written so far.
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(constructions.database).toBe(1);
    expect(blockDom()).toBe(first);
    expect(first.querySelector('tbody td')).toBe(cell);
    expect(document.querySelectorAll('.notes-database-block')).toHaveLength(1);
  });

  it('takes a click on a view tab without moving the editor selection or rebuilding the node view', async () => {
    const { view: mounted, constructions } = await mount({ editable: true, databases: reads() });
    const selection = mounted.state.selection;
    const first = blockDom();
    const second = first.querySelectorAll<HTMLElement>('[role="tab"]')[1]!;

    await act(async () => {
      second.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }));
      second.click();
    });
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(second.getAttribute('aria-selected')).toBe('true');
    expect(mounted.state.selection.eq(selection)).toBe(true);
    expect(constructions.database).toBe(1);
    expect(blockDom()).toBe(first);
    expect(first.querySelector('[data-database-layout-note]')).not.toBeNull();
  });

  it('releases the portal when the block leaves the document', async () => {
    const { view: mounted, portals } = await mount({ editable: true, databases: reads() });
    expect(portals.size).toBe(1);
    const pos = mounted.state.doc.child(0).nodeSize;
    await act(async () => {
      mounted.dispatch(mounted.state.tr.delete(pos, pos + mounted.state.doc.child(1).nodeSize));
    });
    expect(portals.size).toBe(0);
  });
});

describe('the database block view contract', () => {
  function realized() {
    const portals = createPortalRegistry();
    const built = buildNoteEditState([block('Database', [span('')], { kind: 'database', databaseId: 'db-1' })]);
    if (!built.ok) throw new Error('fixture did not build');
    const node = built.state.doc.child(0);
    return databaseBlockView({
      node,
      view: {} as EditorView,
      getPos: () => 0,
      attrs: node.attrs,
      host: { mode: 'realized', requestMode() {}, destroy() {} },
      services: resolveServices({ databases: reads(), portals }),
    });
  }

  it('treats every mutation inside the island as its own, and still lets the selection through', () => {
    const view = realized();
    const inner = document.createElement('table');
    view.dom.appendChild(inner);
    expect(view.ignoreMutation?.({ type: 'childList', target: inner } as unknown as MutationRecord)).toBe(true);
    expect(view.ignoreMutation?.({ type: 'attributes', target: view.dom } as unknown as MutationRecord)).toBe(true);
    expect(view.ignoreMutation?.({ type: 'selection', target: inner } as never)).toBe(false);
  });

  describe('keys on a focused view tab', () => {
    const THREE_VIEWS = [...TWO_VIEWS, { id: 'v3', name: 'Later', layout: 'table' }];

    function press(tab: HTMLElement, key: string): KeyboardEvent {
      const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
      act(() => void tab.dispatchEvent(event));
      return event;
    }

    async function mountThree() {
      const { view: mounted } = await mount({ editable: true, databases: reads(THREE_VIEWS) });
      const tabs = [...blockDom().querySelectorAll<HTMLElement>('[role="tab"]')];
      expect(tabs).toHaveLength(3);
      // With the block node-selected, a key that leaked to the editor would move or delete it.
      const at = mounted.state.doc.child(0).nodeSize;
      act(() => mounted.dispatch(mounted.state.tr.setSelection(NodeSelection.create(mounted.state.doc, at))));
      tabs[0]!.focus();
      return { mounted, tabs, doc: mounted.state.doc, selection: mounted.state.selection };
    }

    it('moves focus with an arrow and leaves the document and selection alone', async () => {
      const { mounted, tabs, doc, selection } = await mountThree();
      const event = press(tabs[0]!, 'ArrowRight');
      expect(document.activeElement).toBe(tabs[1]);
      expect(event.defaultPrevented).toBe(true);
      expect(mounted.state.doc).toBe(doc);
      expect(mounted.state.selection.eq(selection)).toBe(true);
    });

    it('chooses a tab with Enter and leaves the document alone', async () => {
      const { mounted, tabs, doc } = await mountThree();
      const enter = press(tabs[1]!, 'Enter');
      await act(async () => tabs[1]!.click());
      expect(enter.defaultPrevented).toBe(false);
      expect(tabs[1]!.getAttribute('aria-selected')).toBe('true');
      expect(mounted.state.doc).toBe(doc);
    });

    it('does not delete the block on Backspace', async () => {
      const { mounted, tabs, doc } = await mountThree();
      press(tabs[0]!, 'Backspace');
      expect(mounted.state.doc).toBe(doc);
      expect(blockDom()).not.toBeNull();
    });
  });

  it('stops every event from inside the island and from nothing else', () => {
    const view = realized();
    const island = view.dom.firstElementChild!;
    const button = document.createElement('button');
    const text = document.createElement('p');
    island.append(button, text);
    const outside = document.createElement('p');
    view.dom.append(outside);
    const pressOn = (target: Element) => {
      const event = new MouseEvent('mousedown', { bubbles: true });
      target.dispatchEvent(event);
      return view.stopEvent?.(event) ?? false;
    };
    expect(pressOn(button)).toBe(true);
    expect(pressOn(text)).toBe(true);
    expect(pressOn(outside)).toBe(false);
    expect(pressOn(document.body)).toBe(false);
  });

  it('draws the island with the View the services carry, and tells it whether the note is editable', async () => {
    const seen: { databaseId: string; editable: boolean }[] = [];
    const View = ({ databaseId, editable }: { databaseId: string; editable: boolean }) => {
      seen.push({ databaseId, editable });
      return <p data-testid="view">drawn</p>;
    };
    await mount({ editable: false, databases: { ...reads(), View } });
    expect(blockDom().querySelector('[data-testid="view"]')?.textContent).toBe('drawn');
    expect(blockDom().querySelector('thead')).toBeNull();
    expect(seen.length).toBeGreaterThan(0);
    expect(seen.every((call) => call.databaseId === 'db-1' && !call.editable)).toBe(true);
  });

  it('passes editable true from an editable view', async () => {
    const seen: boolean[] = [];
    const View = ({ editable }: { databaseId: string; editable: boolean }) => {
      seen.push(editable);
      return null;
    };
    await mount({ editable: true, databases: { ...reads(), View } });
    expect(seen.length).toBeGreaterThan(0);
    expect(seen.every(Boolean)).toBe(true);
  });
});
