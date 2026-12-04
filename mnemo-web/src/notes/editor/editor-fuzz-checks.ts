import type { Node as PMNode } from 'prosemirror-model';
import { Selection, type EditorState } from 'prosemirror-state';
import type { Decoration, DecorationSet, EditorView } from 'prosemirror-view';
import type { BlockRegistry } from './registry/build';
import type { DocumentMapper } from './mapper/document';
import { walkBlocks } from './projection/document';
import { isWellFormedBlockSid } from '../model/sid';
import { parseBlocks, serializeBlocks } from '../model/wire';
import { heightEstimator, NOTE_CONTENT_WIDTH } from './view/reserved-height';
import { tableHeaderDecorations } from './table/header-decorations';
import { columnSplitterDecorations } from './pipeline/column-splitter';
import { liveStateOf } from './windowing/live-plugin';
import { SHELL_ATTRIBUTE } from './windowing/shell-views';

export interface Failure {
  readonly check: string;
  readonly klass: string;
  readonly detail: string;
}

function normalize(text: string): string {
  return text.replace(/\d+/g, 'N').slice(0, 160);
}

function checkDoc(doc: PMNode): Failure[] {
  try {
    doc.check();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return [{ check: 'doc.check', klass: `doc.check:${normalize(message)}`, detail: message }];
  }
  return [];
}

function checkSids(doc: PMNode, registry: BlockRegistry): Failure[] {
  const failures: Failure[] = [];
  const seen = new Map<string, number>();
  for (const entry of walkBlocks(doc, registry)) {
    const sid = entry.sid;
    if (sid === '') {
      failures.push({
        check: 'sid',
        klass: `sid:missing:${entry.node.type.name}`,
        detail: `a ${entry.node.type.name} at ${String(entry.pos)} has no sid`,
      });
      continue;
    }
    if (!isWellFormedBlockSid(sid)) {
      failures.push({
        check: 'sid',
        klass: `sid:malformed:${entry.node.type.name}`,
        detail: `a ${entry.node.type.name} at ${String(entry.pos)} carries the sid ${JSON.stringify(sid)}`,
      });
    }
    const previous = seen.get(sid);
    if (previous !== undefined) {
      failures.push({
        check: 'sid',
        klass: `sid:duplicate:${entry.node.type.name}`,
        detail: `sid ${sid} is on two blocks, at ${String(previous)} and ${String(entry.pos)}`,
      });
    }
    seen.set(sid, entry.pos);
  }
  return failures;
}

// The schema allows a column cell anywhere so this check catches stranded cells.
const REQUIRED_PARENTS: Readonly<Record<string, readonly string[]>> = {
  columnGroup: ['twoColumn'],
  tableRow: ['table'],
  tableCell: ['tableRow'],
};

function checkStructure(doc: PMNode): Failure[] {
  const failures: Failure[] = [];
  const walk = (node: PMNode, parentName: string, pos: number): void => {
    node.content.forEach((child, offset) => {
      const allowed = REQUIRED_PARENTS[child.type.name];
      if (allowed && !allowed.includes(node.type.name)) {
        failures.push({
          check: 'structure',
          klass: `structure:${child.type.name}-inside-${node.type.name}`,
          detail: `a ${child.type.name} at ${String(pos + offset + 1)} sits inside a ${parentName}, which cannot own one`,
        });
      }
      walk(child, child.type.name, pos + offset + 1);
    });
  };
  walk(doc, 'doc', -1);
  return failures;
}

function checkSelection(state: EditorState): Failure[] {
  const selection = state.selection;
  const size = state.doc.content.size;
  if (selection.from < 0 || selection.to > size || selection.from > selection.to) {
    return [
      {
        check: 'selection',
        klass: 'selection:out-of-range',
        detail: `selection ${String(selection.from)}..${String(selection.to)} against a document of ${String(size)}`,
      },
    ];
  }
  try {
    Selection.fromJSON(state.doc, selection.toJSON() as Parameters<typeof Selection.fromJSON>[1]);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return [
      {
        check: 'selection',
        klass: `selection:unresolvable:${normalize(message)}`,
        detail: message,
      },
    ];
  }
  return [];
}

// Array indexes are dropped so the same difference from two seeds groups together.
function normalizePath(path: string): string {
  return path.replace(/\[\d+\]/g, '[]');
}

function diffJson(a: unknown, b: unknown, path: string, out: string[]): void {
  if (out.length >= 4) return;
  if (a === b) return;
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) {
      out.push(`${path}: ${String(a.length)} entries before, ${String(b.length)} after`);
      return;
    }
    for (let i = 0; i < a.length; i += 1) diffJson(a[i], b[i], `${path}[${String(i)}]`, out);
    return;
  }
  const aObject = typeof a === 'object' && a !== null && !Array.isArray(a);
  const bObject = typeof b === 'object' && b !== null && !Array.isArray(b);
  if (aObject && bObject) {
    const record = a as Record<string, unknown>;
    const type = record.type;
    const base =
      typeof type === 'string' && (b as Record<string, unknown>).type === type
        ? `${path}{${type}}`
        : path;
    const keys = new Set([...Object.keys(record), ...Object.keys(b as Record<string, unknown>)]);
    for (const key of [...keys].sort()) {
      diffJson(record[key], (b as Record<string, unknown>)[key], `${base}.${key}`, out);
    }
    return;
  }
  out.push(`${path}: ${JSON.stringify(a) ?? 'undefined'} became ${JSON.stringify(b) ?? 'undefined'}`);
}

// A difference in these is normalization and not loss. It is reported separately.
const DERIVED_ATTRS: Readonly<Record<string, readonly string[]>> = {
  image: ['alt'],
  table: ['headerRows', 'headerColumns', 'columnWidths'],
};

// Written from document position on every save and read back by nothing.
const DERIVED_EVERYWHERE: readonly string[] = ['order'];

function stripDerived(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stripDerived);
  if (typeof value !== 'object' || value === null) return value;
  const node = value as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(node)) out[key] = stripDerived(entry);
  const derived = typeof node.type === 'string' ? (DERIVED_ATTRS[node.type] ?? []) : [];
  const attrs = out.attrs;
  if (typeof attrs === 'object' && attrs !== null) {
    const copy = { ...(attrs as Record<string, unknown>) };
    for (const key of [...derived, ...DERIVED_EVERYWHERE]) delete copy[key];
    out.attrs = copy;
  }
  return out;
}

export function describeDifference(before: unknown, after: unknown): string {
  const differences: string[] = [];
  diffJson(before, after, 'doc', differences);
  return differences.join(' | ');
}

// Any difference here is content lost on close.
export function checkRoundTrip(doc: PMNode, mapper: DocumentMapper): Failure[] {
  let reloaded: PMNode;
  try {
    const blocks = mapper.fromDoc(doc);
    const wire: unknown = JSON.parse(JSON.stringify(serializeBlocks(blocks)));
    const result = mapper.toDoc(parseBlocks(wire));
    if (!result.ok) {
      return [
        {
          check: 'roundTrip',
          klass: `roundTrip:quarantined:${normalize(result.reason.kind)}`,
          detail: `reopening the saved note quarantines it: ${result.reason.message}`,
        },
      ];
    }
    reloaded = result.doc;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return [
      {
        check: 'roundTrip',
        klass: `roundTrip:threw:${normalize(message)}`,
        detail: message,
      },
    ];
  }

  const before: unknown = doc.toJSON();
  const after: unknown = reloaded.toJSON();
  if (JSON.stringify(before) === JSON.stringify(after)) return [];

  const differences: string[] = [];
  diffJson(stripDerived(before), stripDerived(after), 'doc', differences);
  if (differences.length === 0) {
    const derived: string[] = [];
    diffJson(before, after, 'doc', derived);
    return [
      {
        check: 'roundTripDerived',
        klass: `roundTripDerived:${normalizePath((derived[0] ?? '').split(':')[0])}`,
        detail: derived.join(' | '),
      },
    ];
  }
  const first = differences[0];
  return [
    {
      check: 'roundTrip',
      klass: `roundTrip:${normalizePath(first.split(':')[0])}`,
      detail: differences.join(' | '),
    },
  ];
}

export function checkReservedHeights(view: EditorView, registry: BlockRegistry): Failure[] {
  const estimate = heightEstimator(registry, NOTE_CONTENT_WIDTH);
  const failures: Failure[] = [];
  view.state.doc.forEach((child, pos) => {
    const dom = view.nodeDOM(pos);
    if (!(dom instanceof HTMLElement)) return;
    // A shell is sized by the height model and not by the estimate, and checkWindowing covers it.
    if (dom.hasAttribute(SHELL_ATTRIBUTE)) return;
    const value = dom.style.getPropertyValue('contain-intrinsic-size');
    const carried = Number(/(\d+)px$/.exec(value)?.[1] ?? 0);
    const expected = estimate(child);
    if (carried !== expected) {
      failures.push({
        check: 'reserved-height',
        klass: `reserved-height:${child.type.name}`,
        detail: `${child.type.name} at ${String(pos)} carries "${value}", estimate is ${String(expected)}`,
      });
    }
  });
  return failures;
}

// With windowing on: every block is a live view or an empty shell, the selection sits in live blocks, and live text matches the document.
export function checkWindowing(view: EditorView): Failure[] {
  const live = liveStateOf(view.state);
  if (!live) return [];
  const failures: Failure[] = [];
  const fail = (klass: string, detail: string): void => {
    failures.push({ check: 'windowing', klass: `windowing:${klass}`, detail });
  };
  const doc = view.state.doc;
  const isLiveAt = (index: number): boolean => {
    let pos = 0;
    for (let i = 0; i < index; i += 1) pos += doc.child(i).nodeSize;
    const dom = view.nodeDOM(pos);
    return dom instanceof HTMLElement && !dom.hasAttribute(SHELL_ATTRIBUTE);
  };

  let pos = 0;
  doc.forEach((child, _offset, index) => {
    const dom = view.nodeDOM(pos);
    pos += child.nodeSize;
    if (!(dom instanceof HTMLElement)) {
      fail('no-element', `${child.type.name} ${String(index)} has no element`);
      return;
    }
    if (dom.hasAttribute(SHELL_ATTRIBUTE)) {
      if (dom.childNodes.length > 0) fail('shell-children', `shell ${String(index)} holds ${String(dom.childNodes.length)} nodes`);
      if (live.indices.includes(index)) fail('shell-in-live-set', `${child.type.name} ${String(index)} is in the live set but drawn as a shell`);
      return;
    }
    if (!live.indices.includes(index)) fail('live-outside-set', `${child.type.name} ${String(index)} is drawn live but is not in the live set`);
    const plain = child.childCount > 0 && child.children.every((inline) => inline.isText);
    if (child.type.name === 'paragraph' && plain && dom.textContent !== child.textContent) {
      fail('text', `paragraph ${String(index)} shows "${dom.textContent ?? ''}" and holds "${child.textContent}"`);
    }
  });

  for (const end of [view.state.selection.$anchor, view.state.selection.$head]) {
    const index = Math.min(doc.childCount - 1, end.index(0));
    if (!isLiveAt(index)) fail('selection-in-shell', `the selection end is in block ${String(index)}, which is a shell`);
  }
  return failures;
}

function describeDecorations(decos: readonly Decoration[]): string[] {
  return decos
    .map((deco) => {
      const key = (deco.spec as { key?: string }).key;
      const attrs = (deco as unknown as { type: { attrs?: { class?: string } } }).type.attrs;
      return `${String(deco.from)}-${String(deco.to)}:${key ?? attrs?.class ?? ''}`;
    })
    .sort();
}

const rangeLocalSets: readonly (readonly [string, (doc: PMNode) => Decoration[]])[] = [
  ['notes-table-headers', tableHeaderDecorations],
  ['notes-column-splitter', columnSplitterDecorations],
];

export function checkRangeLocalDecorations(state: EditorState): Failure[] {
  const failures: Failure[] = [];
  for (const [key, rebuild] of rangeLocalSets) {
    const plugin = state.plugins.find((p) => (p as unknown as { key: string }).key.startsWith(key));
    const set = plugin?.getState(state) as DecorationSet | undefined;
    if (!set) continue;
    const held = describeDecorations(set.find());
    const whole = describeDecorations(rebuild(state.doc));
    if (held.join() !== whole.join()) {
      failures.push({ check: 'range-local', klass: `range-local:${key}`, detail: `${key} holds ${held.join(' ')}, a rebuild gives ${whole.join(' ')}` });
    }
  }
  return failures;
}

export function runChecks(
  state: EditorState,
  registry: BlockRegistry,
  mapper: DocumentMapper,
): Failure[] {
  const doc = state.doc;
  const schema = checkDoc(doc);
  // Later checks assume a valid schema. Stop here.
  if (schema.length > 0) return schema;
  return [
    ...checkStructure(doc),
    ...checkSids(doc, registry),
    ...checkSelection(state),
    ...checkRoundTrip(doc, mapper),
  ];
}
