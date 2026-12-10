import { Plugin, PluginKey } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';
import type { Node as PMNode } from 'prosemirror-model';
import { isListItem } from '../blocks/shared';
import { listStartOf, storedListStart } from '../blocks/list-start';
import { onlyEditsText } from './text-only-steps';
import { childStart } from '../view/fragment-index';
import { changedChildren, type ChangedChildren } from './changed-children';
import { createLabelSheet, type ItemLabel, type LabelSheet } from './list-label-sheet';

/** A new object after every edit that can renumber an item. The same object after an edit that only changes text. */
export interface ListNumbering {
  /** How many items store a start. */
  readonly starts: number;
}

export const listNumberKey = new PluginKey<ListNumbering>('notes-list-numbers');

function alphaLabel(index: number): string {
  let n = index;
  let out = '';
  while (n > 0) {
    n -= 1;
    out = String.fromCharCode(97 + (n % 26)) + out;
    n = Math.floor(n / 26);
  }
  return out;
}

const ROMAN: readonly (readonly [number, string])[] = [
  [1000, 'm'], [900, 'cm'], [500, 'd'], [400, 'cd'], [100, 'c'], [90, 'xc'],
  [50, 'l'], [40, 'xl'], [10, 'x'], [9, 'ix'], [5, 'v'], [4, 'iv'], [1, 'i'],
];

// From 4000 on the decimal is used.
function romanLabel(index: number): string {
  if (index >= 4000) return String(index);
  let n = index;
  let out = '';
  for (const [value, glyph] of ROMAN) {
    while (n >= value) {
      out += glyph;
      n -= value;
    }
  }
  return out;
}

// The label sheet appends the period.
export function listLabel(index: number, depth: number): string {
  switch (depth % 3) {
    case 1:
      return alphaLabel(index);
    case 2:
      return romanLabel(index);
    default:
      return String(index);
  }
}

// Their children continue the enclosing run rather than starting one.
const transparentNames: ReadonlySet<string> = new Set(['twoColumn', 'columnGroup']);

export type NumberedVisitor = (
  node: PMNode,
  pos: number,
  index: number,
  number: number,
  depth: number,
  run: number,
) => void;

interface Run {
  id: number;
  index: number;
  start: number;
}

/** Visits the numbered items among the children from `from` up to `to`. A run has to start inside that stretch to be counted right. */
export function forEachNumbered(doc: PMNode, visit: NumberedVisitor, from = 0, to = doc.childCount): void {
  let runs = 0;
  const fresh = (): Run => ({ id: -1, index: -1, start: 1 });
  const step = (child: PMNode, pos: number, depth: number, run: Run): void => {
    // A line holds inline content. It neither counts nor resets a run.
    if (child.isTextblock || child.isText) return;

    if (transparentNames.has(child.type.name)) {
      walk(child, pos + 1, depth, run);
      return;
    }

    if (child.type.name === 'numberedItem') {
      if (run.index < 0) {
        run.id = runs++;
        run.start = listStartOf(child.attrs.meta, depth);
      }
      run.index += 1;
      visit(child, pos, run.index, run.start + run.index, depth, run.id);
      if (child.childCount > 1) walk(child, pos + 1, depth + 1, fresh());
      return;
    }

    // Other blocks break the run and a list item's children start a deeper run.
    run.index = -1;
    if (child.childCount > 1 || !child.firstChild?.isTextblock) {
      walk(child, pos + 1, isListItem(child) ? depth + 1 : depth, fresh());
    }
  };
  const walk = (parent: PMNode, contentStart: number, depth: number, run: Run): void => {
    parent.forEach((child, offset) => step(child, contentStart + offset, depth, run));
  };

  const run = fresh();
  let pos = from === 0 ? 0 : childStart(doc.content, from);
  for (let i = from; i < to; i++) {
    const child = doc.child(i);
    step(child, pos, 0, run);
    pos += child.nodeSize;
  }
}

/**
 * Every numbered item in order. A letter label keeps the default width because it only appears nested and can grow
 * leftward.
 */
export function listItemLabels(doc: PMNode, from = 0, to = doc.childCount): ItemLabel[] {
  const items: { sid: string; text: string; run: number }[] = [];
  const widest = new Map<number, number>();
  forEachNumbered(doc, (node, _pos, _index, number, depth, run) => {
    const text = listLabel(number, depth);
    const sid: unknown = node.attrs.sid;
    items.push({ sid: typeof sid === 'string' ? sid : '', text, run });
    if (depth % 3 === 0) widest.set(run, Math.max(widest.get(run) ?? 0, text.length));
  }, from, to);
  // Digits share one width, so a decimal run is sized by its widest label and the text of 9 and 10 lines up.
  return items.map(({ sid, text, run }) => ({ sid, text, chars: widest.get(run) ?? 1 }));
}

export function listNumberLabels(doc: PMNode): string[] {
  return listItemLabels(doc).map((item) => item.text);
}

function startsIn(node: PMNode): number {
  if (node.isTextblock) return 0;
  let starts = node.type.name === 'numberedItem' && storedListStart(node.attrs.meta) !== null ? 1 : 0;
  if (node.childCount > 1 || !node.firstChild?.isTextblock) node.forEach((child) => (starts += startsIn(child)));
  return starts;
}

function startsBetween(doc: PMNode, from: number, to: number): number {
  let starts = 0;
  for (let i = from; i < to; i++) starts += startsIn(doc.child(i));
  return starts;
}

function carriesRun(node: PMNode): boolean {
  return node.type.name === 'numberedItem' || transparentNames.has(node.type.name);
}

// Writes the labels of the runs an edit touched. A block that is neither numbered nor a column breaks the run.
// Labels past it do not change.
class LabelWriter {
  private doc: PMNode | null = null;
  // Two items with one sid share a rule and dropping either would blank the other. The next write goes over every
  // item.
  private shared = false;
  private readonly sheet: LabelSheet;

  constructor(sheet: LabelSheet) {
    this.sheet = sheet;
  }

  /** Takes a doc whose labels are the same as the last one's. */
  keep(doc: PMNode): void {
    this.doc = doc;
  }

  write(doc: PMNode): void {
    const last = this.shared ? null : this.doc;
    const { from, beforeEnd, afterEnd } = last ? touchedRuns(last, doc) : { from: 0, beforeEnd: 0, afterEnd: doc.childCount };
    const stale = last ? new Set(listItemLabels(last, from, beforeEnd).map((item) => item.sid)) : this.sheet.sids();
    stale.delete('');

    const items = listItemLabels(doc, from, afterEnd).filter((item) => item.sid !== '');
    const written = new Set<string>();
    this.shared = false;
    for (const { sid } of items) {
      if (written.has(sid) || (this.sheet.has(sid) && !stale.has(sid))) this.shared = true;
      written.add(sid);
    }
    this.sheet.write(items);
    for (const sid of written) stale.delete(sid);
    this.sheet.drop(stale);
    this.doc = doc;
  }
}

function touchedRuns(before: PMNode, after: PMNode): ChangedChildren {
  let { from, beforeEnd, afterEnd } = changedChildren(before, after);
  while (from > 0 && carriesRun(after.child(from - 1))) from--;
  while (afterEnd < after.childCount && carriesRun(after.child(afterEnd))) {
    afterEnd++;
    beforeEnd++;
  }
  return { from, beforeEnd, afterEnd };
}

let scopes = 0;

// Labels live in a sheet of their own so a keystroke never touches the document's decorations.
export function numberedListPlugin(): Plugin<ListNumbering> {
  const scope = String(++scopes);
  return new Plugin<ListNumbering>({
    key: listNumberKey,
    state: {
      init: (_config, state) => ({ starts: startsBetween(state.doc, 0, state.doc.childCount) }),
      apply(tr, old, oldState, newState) {
        if (!tr.docChanged || onlyEditsText([tr])) return old;
        const { from, beforeEnd, afterEnd } = changedChildren(oldState.doc, newState.doc);
        return { starts: old.starts - startsBetween(oldState.doc, from, beforeEnd) + startsBetween(newState.doc, from, afterEnd) };
      },
    },
    props: {
      attributes: { 'data-list-scope': scope },
    },
    view(view: EditorView) {
      const sheet = createLabelSheet(view.dom.ownerDocument, scope);
      const labels = new LabelWriter(sheet);
      labels.write(view.state.doc);
      return {
        update(next, prev) {
          if (listNumberKey.getState(next.state) === listNumberKey.getState(prev)) labels.keep(next.state.doc);
          else labels.write(next.state.doc);
        },
        destroy: () => sheet.destroy(),
      };
    },
  });
}
