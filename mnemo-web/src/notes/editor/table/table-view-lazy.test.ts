// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { EditorState } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';

import { createEditorSchema } from '../schema';
import { resolveServices } from '../view/nodeviews';
import { createPortalRegistry } from '../view/portal-registry';
import type { BlockShellHost, RealizedBlockViewArgs } from '../registry/types';
import { createTable } from './model';
import { tableView } from './table-view';

const { schema } = createEditorSchema();
const host: BlockShellHost = { mode: 'realized', requestMode() {}, destroy() {} };

class FakeObserver {
  static instances: FakeObserver[] = [];
  readonly targets = new Set<Element>();
  readonly callback: IntersectionObserverCallback;
  constructor(callback: IntersectionObserverCallback) {
    this.callback = callback;
    FakeObserver.instances.push(this);
  }
  observe(target: Element): void {
    this.targets.add(target);
  }
  unobserve(target: Element): void {
    this.targets.delete(target);
  }
}

function mount() {
  const doc = schema.nodes.doc.create(null, [createTable(schema, 2, 2)]);
  const view = { state: EditorState.create({ schema, doc }), editable: true } as unknown as EditorView;
  const root = document.createElement('div');
  const portals = createPortalRegistry({ lazyRoot: () => root });
  const args: RealizedBlockViewArgs<Record<string, unknown>> = {
    node: doc.firstChild!,
    view,
    getPos: () => 0,
    attrs: doc.firstChild!.attrs,
    host,
    services: resolveServices({ portals }),
  };
  const realized = tableView(args);
  root.append(realized.dom);
  document.body.append(root);
  return { realized, portals, root };
}

describe('table chrome mounting', () => {
  const original = globalThis.IntersectionObserver;
  beforeEach(() => {
    FakeObserver.instances = [];
    globalThis.IntersectionObserver = FakeObserver as unknown as typeof IntersectionObserver;
  });
  afterEach(() => {
    globalThis.IntersectionObserver = original;
    document.body.replaceChildren();
  });

  it('waits until the table is near the viewport', () => {
    const { realized, portals } = mount();
    expect(portals.size).toBe(0);

    FakeObserver.instances[0]!.callback(
      [{ target: realized.dom, isIntersecting: true } as unknown as IntersectionObserverEntry],
      FakeObserver.instances[0] as unknown as IntersectionObserver,
    );

    expect(portals.size).toBe(1);
  });

  it('mounts right away when the caret enters a table that is far away', () => {
    const { realized, portals } = mount();
    const cell = realized.contentDOM!.appendChild(document.createElement('p'));
    cell.textContent = 'a';
    expect(portals.size).toBe(0);

    document.getSelection()?.collapse(cell.firstChild, 0);
    document.dispatchEvent(new Event('selectionchange'));

    expect(portals.size).toBe(1);
  });
});
