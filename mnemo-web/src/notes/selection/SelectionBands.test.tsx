// @vitest-environment jsdom

/** jsdom measures nothing. Every rect the component reads is stubbed. */

import { act, StrictMode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { EditorState } from 'prosemirror-state';
import { EditorView } from 'prosemirror-view';
import { afterEach, describe, expect, it } from 'vitest';
import type { Node as PMNode } from 'prosemirror-model';

import { createEditorSchema } from '../editor/schema';
import { blockSelectionKey, blockSelectionPlugin } from './block-selection-plugin';
import { coveredBlockRanges } from './delete-selected';
import { SelectionBands } from './SelectionBands';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const { schema, registry } = createEditorSchema();

const line = (text?: string): PMNode => schema.nodes.line.create(null, text ? schema.text(text) : null);
const para = (text: string, sid: string): PMNode =>
  schema.nodes.paragraph.create({ sid, id: sid }, line(text));
const cell = (text: string, sid: string): PMNode =>
  schema.nodes.tableCell.create({ sid, id: sid }, line(text));
const tableOf = (...cells: PMNode[]): PMNode =>
  schema.nodes.table.create({ columnWidths: [] }, [
    line(),
    schema.nodes.tableRow.create(null, [line(), ...cells]),
  ]);
const column = (sid: string, ...blocks: PMNode[]): PMNode =>
  schema.nodes.columnGroup.create({ sid, id: sid }, [line(), ...blocks]);
const twoColumnOf = (left: PMNode, right: PMNode): PMNode =>
  schema.nodes.twoColumn.create({ sid: 'tc', id: 'tc' }, [line(), left, right]);
const docOf = (...blocks: PMNode[]): PMNode => schema.nodes.doc.create(null, blocks);

function box(left: number, top: number, right: number, bottom: number): DOMRect {
  return {
    x: left,
    y: top,
    left,
    top,
    right,
    bottom,
    width: right - left,
    height: bottom - top,
    toJSON: () => ({}),
  } as DOMRect;
}

function posOf(doc: PMNode, sid: string): number {
  let found = -1;
  doc.descendants((node, pos) => {
    if (found >= 0) return false;
    if (node.attrs.sid === sid) found = pos;
    return true;
  });
  return found;
}

let view: EditorView | null = null;
let root: Root | null = null;

afterEach(() => {
  act(() => root?.unmount());
  root = null;
  view?.destroy();
  view = null;
  document.body.replaceChildren();
});

interface PaintedBand {
  readonly left: number;
  readonly width: number;
}

function paint(
  doc: PMNode,
  selected: readonly string[],
  stub?: (view: EditorView) => void,
): PaintedBand[] {
  const scroll = document.createElement('div');
  const mount = document.createElement('div');
  scroll.append(mount);
  document.body.appendChild(scroll);
  scroll.getBoundingClientRect = () => box(0, 0, 600, 400);

  view = new EditorView(mount, {
    state: EditorState.create({ schema, doc, plugins: [blockSelectionPlugin(registry)] }),
  });
  view.dom.getBoundingClientRect = () => box(100, 0, 500, 400);
  [...view.dom.children].forEach((child, index) => {
    child.getBoundingClientRect = () => box(100, index * 50, 500, index * 50 + 40);
  });
  stub?.(view);

  const host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  act(() => {
    root?.render(
      <StrictMode>
        <SelectionBands view={view!} registry={registry} scrollRef={{ current: scroll }} />
      </StrictMode>,
    );
  });
  act(() => {
    view?.dispatch(
      view.state.tr.setMeta(blockSelectionKey, {
        type: 'set',
        selection: { selected: new Set(selected), anchorSid: selected[0] ?? null },
      }),
    );
  });

  return [...document.querySelectorAll<HTMLElement>('.notes-selection-band')].map((el) => ({
    left: Number.parseFloat(el.style.left),
    width: Number.parseFloat(el.style.width),
  }));
}

describe('the painted selection', () => {
  it('paints one band over a selected block', () => {
    const doc = docOf(para('before', 'p1'), para('after', 'p2'));
    expect(paint(doc, ['p1']).length).toBe(1);
  });

  it('keeps the same box while a band that covers the pane scrolls', async () => {
    const doc = docOf(para('one', 'p1'), para('two', 'p2'));
    const place = (from: number) => (mounted: EditorView) => {
      [...mounted.dom.children].forEach((child, index) => {
        child.getBoundingClientRect = () => box(100, from + index * 5000, 500, from + (index + 1) * 5000);
      });
    };
    paint(doc, ['p1', 'p2'], place(-3000));
    const band = document.querySelector<HTMLElement>('.notes-selection-band')!;
    const before = [band.style.top, band.style.height];
    expect(before).toEqual(['-24px', '448px']);

    let changes = 0;
    const observer = new MutationObserver((records) => (changes += records.length));
    observer.observe(band.parentElement!, { subtree: true, attributes: true, childList: true });
    place(-3700)(view!);
    await act(async () => {
      window.dispatchEvent(new Event('scroll'));
      await new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));
    });
    observer.disconnect();
    expect(changes).toBe(0);
    expect([band.style.top, band.style.height]).toEqual(before);
  });

  it('paints nothing when nothing is selected', () => {
    const doc = docOf(para('before', 'p1'), para('after', 'p2'));
    expect(paint(doc, []).length).toBe(0);
  });
});

describe('the painted selection over a table', () => {
  const doc = (): PMNode => docOf(para('before', 'p1'), tableOf(cell('a', 'c1'), cell('b', 'c2')));

  it('paints nothing when delete would remove nothing', () => {
    expect(coveredBlockRanges(doc(), registry, new Set(['c2']))).toEqual([]);
    expect(paint(doc(), ['c2']).length).toBe(0);
  });

  it('paints the table whole once every cell is covered', () => {
    const bands = paint(doc(), ['c1', 'c2']);
    expect(bands.length).toBe(1);
    expect(bands[0].width).toBeGreaterThanOrEqual(400);
  });
});

describe('the painted selection beside a table', () => {
  it('follows the table frame, not its handle gutters', () => {
    const doc = docOf(para('before', 'p1'), tableOf(cell('a', 'c1'), cell('b', 'c2')));
    paint(doc, ['p1', 'c1', 'c2'], (current) => {
      const table = current.dom.children[1];
      table.classList.add('notes-table');
      const frame = document.createElement('div');
      frame.className = 'notes-table-frame';
      frame.getBoundingClientRect = () => box(100, 60, 300, 80);
      table.append(frame);
    });
    const bands = [...document.querySelectorAll<HTMLElement>('.notes-selection-band')];
    expect(bands).toHaveLength(1);
    expect(Number.parseFloat(bands[0].style.top)).toBe(-2);
    expect(Number.parseFloat(bands[0].style.top) + Number.parseFloat(bands[0].style.height)).toBe(82);
  });
});

describe('the painted selection over a two-column row', () => {
  const doc = (): PMNode =>
    docOf(twoColumnOf(column('colA', para('left', 'sA')), column('colB', para('right', 'sB'))));

  function stubLeftLane(current: EditorView): void {
    const el = current.nodeDOM(posOf(current.state.doc, 'sA'));
    if (el instanceof HTMLElement) el.getBoundingClientRect = () => box(100, 0, 300, 40);
  }

  it('bands only the selected lane, not the row', () => {
    const bands = paint(doc(), ['sA'], stubLeftLane);
    expect(bands.length).toBe(1);
    expect(bands[0].width).toBeLessThan(300);
  });

  it('bands the row whole when both lanes are selected', () => {
    const bands = paint(doc(), ['sA', 'sB'], stubLeftLane);
    expect(bands.length).toBe(1);
    expect(bands[0].width).toBeGreaterThanOrEqual(400);
  });
});
