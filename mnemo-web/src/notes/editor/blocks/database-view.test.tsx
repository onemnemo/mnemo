// @vitest-environment jsdom

/**
 * The database block's node view in a real editor: the island mounts through the portal layer in an
 * editable and a read-only view, ProseMirror leaves the island's own DOM work alone, and a mount with
 * nothing to draw from keeps the neutral line.
 */

import { act, StrictMode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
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
    bundle: { NotesEditor: { Database: 'Database', DatabaseNameColumn: 'Name', DatabaseRowUntitled: 'Untitled' } },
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

function reads(): DatabaseReadServices & { gets: number } {
  const counter = { gets: 0 };
  return Object.assign(counter, {
    get: () => {
      counter.gets += 1;
      return Promise.resolve({ id: 'db-1', title: 'Reading list', placement: 'inline', layout: 'table' });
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

  it('stops events from its controls and from nothing else', () => {
    const view = realized();
    const button = document.createElement('button');
    const text = document.createElement('p');
    view.dom.append(button, text);
    const pressOn = (target: Element) => {
      const event = new MouseEvent('mousedown', { bubbles: true });
      target.dispatchEvent(event);
      return view.stopEvent?.(event) ?? false;
    };
    expect(pressOn(button)).toBe(true);
    expect(pressOn(text)).toBe(false);
    expect(pressOn(document.body)).toBe(false);
  });
});
