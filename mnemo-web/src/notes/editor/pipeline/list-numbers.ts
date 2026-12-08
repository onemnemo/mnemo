import { Plugin, PluginKey, type EditorState } from 'prosemirror-state';
import { Decoration, DecorationSet } from 'prosemirror-view';
import type { Node as PMNode } from 'prosemirror-model';
import { isListItem } from '../blocks/shared';
import { listStartOf, storedListStart } from '../blocks/list-start';
import { onlyEditsText } from './text-only-steps';

export interface ListNumbering {
  readonly decorations: DecorationSet;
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

// The stylesheet appends the period.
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

export function listNumberDecorations(doc: PMNode): Decoration[] {
  return collect(doc).decorations;
}

function collect(doc: PMNode): { decorations: Decoration[]; anyStart: boolean } {
  const items: { from: number; to: number; label: string; run: number }[] = [];
  const widest = new Map<number, number>();
  let anyStart = false;
  forEachNumbered(doc, (node, pos, _index, number, depth, run) => {
    if (!anyStart && storedListStart(node.attrs.meta) !== null) anyStart = true;
    const label = listLabel(number, depth);
    items.push({ from: pos, to: pos + node.nodeSize, label, run });
    if (depth % 3 === 0) widest.set(run, Math.max(widest.get(run) ?? 0, label.length));
  });
  // Digits share one width, so a decimal run is sized by its widest label and the text of 9 and 10 lines up.
  // Letter labels vary in width and only appear nested, where growing leftward stays inside the block.
  const decorations = items.map(({ from, to, label, run }) => {
    const chars = widest.get(run);
    return Decoration.node(from, to, chars === undefined
      ? { 'data-list-number': label }
      : { 'data-list-number': label, style: `--list-label-chars: ${String(chars)}` });
  });
  return { decorations, anyStart };
}

function numberingOf(doc: PMNode): ListNumbering {
  const { decorations, anyStart } = collect(doc);
  return { decorations: DecorationSet.create(doc, decorations), anyStart };
}

export function numberedListPlugin(): Plugin<ListNumbering> {
  return new Plugin<ListNumbering>({
    key: listNumberKey,
    state: {
      init: (_config, state) => numberingOf(state.doc),
      apply(tr, old, _oldState, newState) {
        if (!tr.docChanged) return old;
        if (onlyEditsText([tr])) return { decorations: old.decorations.map(tr.mapping, tr.doc), anyStart: old.anyStart };
        return numberingOf(newState.doc);
      },
    },
    props: {
      decorations(this: Plugin<ListNumbering>, state: EditorState) {
        return this.getState(state)?.decorations;
      },
    },
  });
}
