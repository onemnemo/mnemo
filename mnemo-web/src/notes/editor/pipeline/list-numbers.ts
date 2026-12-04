import { Plugin, PluginKey } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';
import type { Node as PMNode } from 'prosemirror-model';
import { isListItem } from '../blocks/shared';
import { listStartOf, storedListStart } from '../blocks/list-start';
import { onlyEditsText } from './text-only-steps';
import { createLabelSheet, type ItemLabel } from './list-label-sheet';

export interface ListNumbering {
  /** Label by block sid. A block with no sid yet has none. */
  readonly labels: ReadonlyMap<string, ItemLabel>;
  readonly anyStart: boolean;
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

export function forEachNumbered(doc: PMNode, visit: NumberedVisitor): void {
  let runs = 0;
  const fresh = (): Run => ({ id: -1, index: -1, start: 1 });
  const walk = (parent: PMNode, contentStart: number, depth: number, run: Run): void => {
    let offset = contentStart;
    parent.forEach((child) => {
      const pos = offset;
      offset += child.nodeSize;
      // A line holds inline content so it neither counts nor resets a run.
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
    });
  };

  walk(doc, 0, 0, fresh());
}

/** Every numbered item in order. A letter label keeps the default width, as it only appears nested and can grow leftward. */
export function listItemLabels(doc: PMNode): ItemLabel[] {
  const items: { sid: string; text: string; run: number }[] = [];
  const widest = new Map<number, number>();
  forEachNumbered(doc, (node, _pos, _index, number, depth, run) => {
    const text = listLabel(number, depth);
    const sid: unknown = node.attrs.sid;
    items.push({ sid: typeof sid === 'string' ? sid : '', text, run });
    if (depth % 3 === 0) widest.set(run, Math.max(widest.get(run) ?? 0, text.length));
  });
  // Digits share one width, so a decimal run is sized by its widest label and the text of 9 and 10 lines up.
  return items.map(({ sid, text, run }) => ({ sid, text, chars: widest.get(run) ?? 1 }));
}

export function listNumberLabels(doc: PMNode): string[] {
  return listItemLabels(doc).map((item) => item.text);
}

function numberingOf(doc: PMNode): ListNumbering {
  const labels = new Map<string, ItemLabel>();
  for (const item of listItemLabels(doc)) if (item.sid !== '') labels.set(item.sid, item);
  let anyStart = false;
  forEachNumbered(doc, (node) => {
    if (!anyStart && storedListStart(node.attrs.meta) !== null) anyStart = true;
  });
  return { labels, anyStart };
}

let scopes = 0;

// Labels live in a sheet of their own so a keystroke never touches the document's decorations.
export function numberedListPlugin(): Plugin<ListNumbering> {
  const scope = String(++scopes);
  return new Plugin<ListNumbering>({
    key: listNumberKey,
    state: {
      init: (_config, state) => numberingOf(state.doc),
      apply(tr, old, _oldState, newState) {
        if (!tr.docChanged || onlyEditsText([tr])) return old;
        return numberingOf(newState.doc);
      },
    },
    props: {
      attributes: { 'data-list-scope': scope },
    },
    view(view: EditorView) {
      const sheet = createLabelSheet(view.dom.ownerDocument, scope);
      sheet.sync(listNumberKey.getState(view.state)?.labels ?? new Map());
      return {
        update(next, prev) {
          const now = listNumberKey.getState(next.state);
          if (now && now !== listNumberKey.getState(prev)) sheet.sync(now.labels);
        },
        destroy: () => sheet.destroy(),
      };
    },
  });
}
