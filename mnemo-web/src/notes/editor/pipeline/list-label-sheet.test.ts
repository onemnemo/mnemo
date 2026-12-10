// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { EditorState } from 'prosemirror-state';
import { EditorView } from 'prosemirror-view';
import type { Node as PMNode } from 'prosemirror-model';

import { createEditorSchema } from '../schema';
import { forEachNumbered, listItemLabels, listLabel, listNumberKey, numberedListPlugin } from './list-numbers';
import { eightNineTen, mount, numbered, text } from './list-start-fixtures';

const { schema } = createEditorSchema();

let counter = 0;
function line(value?: string): PMNode {
  return schema.nodes.line.create(null, value ? schema.text(value) : null);
}
function item(value: string, kind: 'numberedItem' | 'bulletItem' = 'numberedItem', meta: object = {}, ...children: PMNode[]): PMNode {
  const sid = `s${String(++counter).padStart(4, '0')}`;
  return schema.nodes[kind].create({ sid, id: sid, meta }, [line(value), ...children]);
}
function para(value: string): PMNode {
  const sid = `s${String(++counter).padStart(4, '0')}`;
  return schema.nodes.paragraph.create({ sid, id: sid }, line(value));
}
function column(...blocks: PMNode[]): PMNode {
  return schema.nodes.columnGroup.create(null, [line(), ...blocks]);
}
function twoColumn(left: PMNode, right: PMNode): PMNode {
  return schema.nodes.twoColumn.create(null, [line(), left, right]);
}
function docOf(...blocks: PMNode[]): PMNode {
  return schema.nodes.doc.create(null, blocks);
}

const views: EditorView[] = [];

function viewOf(state: EditorState): EditorView {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const view = new EditorView(host, { state });
  views.push(view);
  return view;
}

function viewOfDoc(doc: PMNode): EditorView {
  return viewOf(EditorState.create({ schema, doc, plugins: [numberedListPlugin()] }));
}

afterEach(() => {
  while (views.length > 0) views.pop()!.destroy();
  vi.restoreAllMocks();
});

function sheetFor(view: EditorView): CSSStyleSheet {
  const scope = view.dom.getAttribute('data-list-scope');
  const element = document.head.querySelector(`style[data-list-labels="${String(scope)}"]`) as HTMLStyleElement;
  return element.sheet as CSSStyleSheet;
}

function contentOf(rule: CSSStyleRule): string {
  return /^"([^"]*)"$/.exec(rule.style.getPropertyValue('--list-label').trim())![1];
}

function rendered(view: EditorView): string[] {
  const byClass = new Map<string, string>();
  for (const rule of Array.from(sheetFor(view).cssRules) as CSSStyleRule[]) {
    const match = /\.(nl-[a-z0-9]+)\[data-numbered\]/.exec(rule.selectorText);
    if (match) byClass.set(match[1], contentOf(rule));
  }
  return Array.from(view.dom.querySelectorAll('li[data-numbered]')).map((li) => {
    const cls = Array.from(li.classList).find((c) => c.startsWith('nl-'));
    return cls ? (byClass.get(cls) ?? '') : '';
  });
}

function expected(doc: PMNode): string[] {
  const out: string[] = [];
  forEachNumbered(doc, (_node, _pos, _index, number, depth) => out.push(`${listLabel(number, depth)}.`));
  return out;
}

describe('rendered list labels', () => {
  const cases: [string, () => PMNode][] = [
    ['a run', () => docOf(item('a'), item('b'), item('c'))],
    ['runs broken by other blocks', () => docOf(item('a'), item('b'), para('x'), item('c'), item('d', 'bulletItem'), item('e'))],
    ['stored starts', () => docOf(item('a', 'numberedItem', { listStart: 8 }), item('b'), para('x'), item('c', 'numberedItem', { listStart: 0 }), item('d'))],
    ['a start that nothing can use', () => docOf(item('a', 'numberedItem', { listStart: -4 }), item('b', 'numberedItem', { listStart: 'soon' }))],
    [
      'the depth cycle',
      () => docOf(item('1', 'numberedItem', {}, item('a', 'numberedItem', {}, item('i', 'numberedItem', {}, item('deep'), item('deeper'))))),
    ],
    ['a nested run past the letters', () => docOf(item('p', 'numberedItem', {}, ...Array.from({ length: 30 }, (_, i) => item(`n${String(i)}`))))],
    [
      'a list under a bullet and a nested start',
      () => docOf(item('b', 'bulletItem', {}, item('x'), item('y', 'numberedItem', { listStart: 3 })), item('z')),
    ],
    [
      'columns that continue the enclosing run',
      () => docOf(item('top'), twoColumn(column(item('l1'), item('l2')), column(item('r1'))), item('after')),
    ],
    [
      'a run inside columns and a nested two-column',
      () =>
        docOf(item('a'), twoColumn(column(twoColumn(column(item('deep')), column(item('deeper')))), column(item('l'), para('gap'), item('r')))),
    ],
    ['a two-column inside a sub-list', () => docOf(item('one', 'numberedItem', {}, item('x'), twoColumn(column(item('l')), column(item('r'))), item('y')))],
  ];

  for (const [name, build] of cases) {
    it(`matches forEachNumbered for ${name}`, () => {
      const doc = build();
      const view = viewOfDoc(doc);
      expect(rendered(view)).toEqual(expected(doc));
      expect(rendered(view).length).toBeGreaterThan(0);
    });
  }

  it('matches the labels of the list-start fixtures', () => {
    const built = mount([...eightNineTen(), text('gap'), numbered('one', undefined, [numbered('x'), numbered('y')]), numbered('two')]);
    const view = viewOf(built.state);
    expect(rendered(view)).toEqual(expected(built.state.doc));
    expect(rendered(view).slice(0, 3)).toEqual(['8.', '9.', '10.']);
  });

  it('gives each editor its own sheet', () => {
    const one = viewOfDoc(docOf(item('a'), item('b')));
    const two = viewOfDoc(docOf(item('x', 'numberedItem', { listStart: 5 })));
    expect(rendered(one)).toEqual(['1.', '2.']);
    expect(rendered(two)).toEqual(['5.']);
    two.destroy();
    views.splice(views.indexOf(two), 1);
    expect(document.head.querySelectorAll('style[data-list-labels]')).toHaveLength(1);
  });

  it('follows a structural edit and writes only the labels that changed', () => {
    const view = viewOfDoc(docOf(item('a'), item('b'), item('c'), item('d')));
    const sheet = sheetFor(view);
    const insert = vi.spyOn(sheet, 'insertRule');
    const remove = vi.spyOn(sheet, 'deleteRule');
    const set = vi.spyOn(CSSStyleDeclaration.prototype, 'setProperty');

    view.dispatch(view.state.tr.insert(view.state.doc.child(0).nodeSize, para('break')));
    expect(rendered(view)).toEqual(expected(view.state.doc));
    expect(rendered(view)).toEqual(['1.', '1.', '2.', '3.']);
    expect(insert).not.toHaveBeenCalled();
    expect(remove).not.toHaveBeenCalled();
    expect(set).toHaveBeenCalledTimes(3);
  });

  it('widens every item of a run when the run reaches two digits', () => {
    const view = viewOfDoc(docOf(...Array.from({ length: 9 }, (_, i) => item(`n${String(i)}`))));
    const widths = (): string[] => (Array.from(sheetFor(view).cssRules) as CSSStyleRule[]).map((rule) => rule.style.getPropertyValue('--list-label-chars').trim());
    expect(widths()).toEqual(Array<string>(9).fill('1'));
    view.dispatch(view.state.tr.insert(view.state.doc.content.size, item('tenth')));
    expect(widths()).toEqual(Array<string>(10).fill('2'));
  });

  it('drops the rule of a removed item and adds one for a new item', () => {
    const view = viewOfDoc(docOf(item('a'), item('b'), item('c')));
    const sheet = sheetFor(view);
    expect(sheet.cssRules).toHaveLength(3);
    view.dispatch(view.state.tr.delete(0, view.state.doc.child(0).nodeSize));
    expect(sheet.cssRules).toHaveLength(2);
    expect(rendered(view)).toEqual(['1.', '2.']);
    view.dispatch(view.state.tr.insert(0, item('new')));
    expect(sheet.cssRules).toHaveLength(3);
    expect(rendered(view)).toEqual(['1.', '2.', '3.']);
  });
});

describe('labels after many edits', () => {
  function random(seed: number): () => number {
    let state = seed;
    return () => {
      state = (state * 1103515245 + 12345) & 0x7fffffff;
      return state / 0x7fffffff;
    };
  }

  const makers: ((next: () => number) => PMNode)[] = [
    () => item('n'),
    () => item('n'),
    (next) => item('s', 'numberedItem', { listStart: Math.floor(next() * 120) }),
    () => item('p', 'numberedItem', {}, item('x'), item('y')),
    () => item('b', 'bulletItem', {}, item('z')),
    () => para('break'),
    () => twoColumn(column(item('l'), item('m')), column(item('r'))),
  ];

  it('match a full count after inserts, removals, moves, text edits and repeated names', () => {
    const next = random(7);
    const build = (): PMNode => makers[Math.floor(next() * makers.length)](next);
    const view = viewOfDoc(docOf(...Array.from({ length: 40 }, build)));
    const startOf = (i: number): number => {
      let pos = 0;
      for (let k = 0; k < i; k++) pos += view.state.doc.child(k).nodeSize;
      return pos;
    };
    for (let step = 0; step < 300; step++) {
      const { doc } = view.state;
      const i = Math.floor(next() * doc.childCount);
      const node = doc.child(i);
      const tr = view.state.tr;
      const kind = next();
      if (kind < 0.35 || doc.childCount < 10) tr.insert(startOf(i), build());
      else if (kind < 0.6) tr.delete(startOf(i), startOf(i) + node.nodeSize);
      else if (kind < 0.75) tr.delete(startOf(i), startOf(i) + node.nodeSize).insert(0, node);
      else if (kind < 0.9) tr.insertText('t', startOf(i) + 2);
      else {
        // A copy holds the names of its original until the next step renames it.
        view.dispatch(tr.insert(startOf(i), node));
        const copy = build();
        view.dispatch(view.state.tr.replaceWith(startOf(i), startOf(i) + node.nodeSize, copy));
      }
      if (tr.docChanged && kind < 0.9) view.dispatch(tr);

      expect(rendered(view), `step ${String(step)}`).toEqual(expected(view.state.doc));
      const widths = new Map((Array.from(sheetFor(view).cssRules) as CSSStyleRule[])
        .map((rule) => [/\.nl-([a-z0-9]+)/.exec(rule.selectorText)![1], Number(rule.style.getPropertyValue('--list-label-chars'))]));
      const wanted = listItemLabels(view.state.doc);
      expect(widths.size, `step ${String(step)}`).toBe(wanted.length);
      for (const { sid, chars } of wanted) expect(widths.get(sid), `step ${String(step)} ${sid}`).toBe(chars);
    }
  }, 60_000);

  it('writes nothing for the runs an edit did not touch', () => {
    const view = viewOfDoc(docOf(item('a'), item('b'), para('x'), item('c'), para('y'), item('d'), item('e')));
    const set = vi.spyOn(CSSStyleDeclaration.prototype, 'setProperty');
    const write = vi.spyOn(sheetFor(view), 'insertRule');
    view.dispatch(view.state.tr.insert(view.state.doc.content.size, item('f')));
    expect(set).not.toHaveBeenCalled();
    expect(write).toHaveBeenCalledTimes(1);
  });
});

describe('typing in a numbered note', () => {
  it('does no numbering work and leaves the sheet alone', () => {
    const view = viewOfDoc(docOf(item('alpha'), item('beta'), para('x'), item('gamma')));
    const sheet = sheetFor(view);
    const before = rendered(view);
    const insert = vi.spyOn(sheet, 'insertRule');
    const remove = vi.spyOn(sheet, 'deleteRule');
    const set = vi.spyOn(CSSStyleDeclaration.prototype, 'setProperty');
    const numbering = listNumberKey.getState(view.state);

    for (let i = 0; i < 5; i++) view.dispatch(view.state.tr.insertText('z', 3));

    expect(listNumberKey.getState(view.state)).toBe(numbering);
    expect(insert).not.toHaveBeenCalled();
    expect(remove).not.toHaveBeenCalled();
    expect(set).not.toHaveBeenCalled();
    expect(rendered(view)).toEqual(before);
  });
});
