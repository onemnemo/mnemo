// @vitest-environment jsdom

// Inert unless FUZZ_SEEDS is set. Run with FUZZ_SEEDS=200 npx vitest run src/notes/editor/editor-fuzz.local.test.ts
// Also reads the env vars FUZZ_OPS FUZZ_FIRST_SEED FUZZ_SKIP and FUZZ_REPORT.
// FUZZ_WINDOWING=1 mounts the note with windowing on and moves a small window to a random place before every operation.

import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { EditorState } from 'prosemirror-state';
import type { EditorView } from 'prosemirror-view';
import { buildNoteEditState } from '../edit/build-edit-state';
import { mountEditor } from './view/mount';
import type { DocumentMapper } from './mapper/document';
import type { BlockRegistry } from './registry/build';
import type { EditorServices } from './registry/types';
import { defaultTextStyle, type Block, type BlockPayload, type BlockType, type InlineSpan } from '../model/types';
import { blockSidLength, mintSid } from '../model/sid';
import { makeRng, type Rng } from './editor-fuzz-random';
import { applyOp, describeOp, generateOp, type FuzzContext, type FuzzOp } from './editor-fuzz-ops';
import { checkRangeLocalDecorations, checkReservedHeights, checkWindowing, describeDifference, runChecks, type Failure } from './editor-fuzz-checks';
import { liveStateOf, liveTransaction } from './windowing/live-plugin';

function normalizeDifference(difference: string): string {
  return difference
    .split(' | ')[0]
    .split(':')[0]
    .replace(/\[\d+\]/g, '[]')
    .slice(0, 80);
}

function envNumber(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw === '') return fallback;
  const value = Number(raw);
  return Number.isFinite(value) ? value : fallback;
}

const SEED_COUNT = envNumber('FUZZ_SEEDS', 200);
const OP_COUNT = envNumber('FUZZ_OPS', 150);
const FIRST_SEED = envNumber('FUZZ_FIRST_SEED', 1);
const SKIPPED = (process.env.FUZZ_SKIP ?? '')
  .split(',')
  .map((entry) => entry.trim())
  .filter((entry) => entry !== '');

// A skip entry matches by prefix so one entry covers a family of messages.
function isSkipped(klass: string): boolean {
  return SKIPPED.some((entry) => klass.startsWith(entry));
}
const REPORT_PATH = process.env.FUZZ_REPORT ?? '';
const WINDOWING = process.env.FUZZ_WINDOWING === '1';

// Reported as notes and never end a sequence.
const NON_BLOCKING = new Set(['roundTripDerived']);

const UNDO_PROBE_RATE = 0.25;
const SHRINK_BUDGET = 500;

function span(text: string, style: Partial<typeof defaultTextStyle> = {}): InlineSpan {
  return { kind: 'text', text, style: { ...defaultTextStyle, ...style } };
}

let blockCounter = 0;

function makeBlock(
  type: BlockType,
  spans: InlineSpan[],
  payload: BlockPayload = { kind: 'empty' },
  children: Block[] | null = null,
): Block {
  blockCounter += 1;
  return {
    id: `fuzz-${String(blockCounter)}`,
    sid: '',
    type,
    spans,
    payload,
    meta: {},
    order: 0,
    children,
  };
}

// Mapper fixture ids are not valid sids so real sids are minted here.
function withSids(blocks: readonly Block[], taken: Set<string> = new Set()): Block[] {
  return blocks.map((block) => {
    const sid = mintSid(taken, blockSidLength);
    taken.add(sid);
    return {
      ...block,
      sid,
      children: block.children ? withSids(block.children, taken) : null,
    };
  });
}

function proseStart(): Block[] {
  return [
    makeBlock('Text', [span('the first paragraph, with '), span('bold', { bold: true }), span(' inside it')]),
    makeBlock('Text', [span('')]),
    makeBlock('Text', [span('a second paragraph')]),
  ];
}

function richStart(): Block[] {
  return [
    makeBlock('Heading2', [span('A heading', { bold: true })]),
    makeBlock('BulletList', [span('first bullet')]),
    makeBlock('BulletList', [span('second bullet')]),
    makeBlock('Checklist', [span('a task')], { kind: 'checklist', checked: false }),
    makeBlock('Quote', [span('a quoted line')]),
    makeBlock('Code', [span('const x = 1;')], { kind: 'code', language: 'typescript', source: 'const x = 1;' }),
    makeBlock('Callout', [span('remember')], { kind: 'callout', emoji: '\u{1F4A1}', tone: 'note' }),
    makeBlock('Divider', [span('')]),
    makeBlock('Text', [span('trailing text')]),
  ];
}

function structuralStart(): Block[] {
  const cell = (text: string): Block =>
    makeBlock('ColumnGroup', [span('')], { kind: 'empty' }, [makeBlock('Text', [span(text)])]);
  return [
    makeBlock('Text', [span('above the split')]),
    makeBlock('TwoColumn', [span('')], { kind: 'twoColumn', splitRatio: 0.5 }, [cell('left'), cell('right')]),
    makeBlock('Equation', [span('')], { kind: 'equation', latex: 'E = mc^2' }),
    makeBlock('Image', [span('a caption')], {
      kind: 'image',
      path: 'attachment:fuzz01',
      alt: 'a caption',
      width: 240,
      align: 'center',
      crop: null,
    }),
    makeBlock('Text', [span('below')]),
  ];
}

function tableStart(): Block[] {
  const grid = [
    ['Drug', 'Class'],
    ['Levodopa', 'Precursor'],
  ];
  return [
    makeBlock('Heading3', [span('Doses')]),
    makeBlock(
      'Table',
      [span('')],
      {
        kind: 'table',
        columnWidths: [120, 140],
        headerRows: [true, false],
        headerColumns: [false, false],
        fullWidth: false,
      },
      grid.map((row) =>
        makeBlock(
          'TableRow',
          [span('')],
          { kind: 'empty' },
          row.map((value) => makeBlock('TableCell', [span(value)], { kind: 'tableCell', fill: '' })),
        ),
      ),
    ),
    makeBlock('Text', [span('after the table')]),
  ];
}

const STARTS: readonly { readonly name: string; readonly build: () => Block[] }[] = [
  { name: 'prose', build: proseStart },
  { name: 'rich', build: richStart },
  { name: 'structural', build: structuralStart },
  { name: 'table', build: tableStart },
];

function startFor(seed: number): { name: string; blocks: Block[] } {
  const entry = STARTS[seed % STARTS.length];
  return { name: entry.name, blocks: withSids(entry.build()) };
}

const PIXEL = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';

const services: Partial<EditorServices> = {
  resolveNoteTitle: () => 'A referenced note',
  assetUrl: () => PIXEL,
  uploadAsset: () => Promise.resolve('attachment:fuzz-upload'),
};

interface Harness {
  readonly view: EditorView;
  readonly registry: BlockRegistry;
  readonly mapper: DocumentMapper;
  appendedDocChanges: number;
  /** History groups on its own clock so an undo may fall between two typed characters. */
  readonly seen: Set<string>;
  /** Turned off while the harness is probing so a probe cannot vouch for itself. */
  recording: boolean;
  destroy(): void;
}

function mountHarness(blocks: readonly Block[]): Harness {
  const built = buildNoteEditState(blocks, services, { windowing: WINDOWING });
  if (!built.ok) throw new Error(`the starting document quarantined: ${built.reason.message}`);

  const mount = document.createElement('div');
  document.body.appendChild(mount);
  const windowCtx = liveStateOf(built.state)?.ctx;
  if (windowCtx) windowCtx.windowStep = 1;
  const mounted = mountEditor({ mount, state: built.state, registry: built.registry, services, reserveHeights: true });

  const harness: Harness = {
    view: mounted.view,
    registry: built.registry,
    mapper: built.mapper,
    appendedDocChanges: 0,
    seen: new Set<string>([JSON.stringify(mounted.view.state.doc.toJSON())]),
    recording: true,
    destroy(): void {
      mounted.destroy();
      mount.remove();
    },
  };

  // Set after mount so the mount's own repairs are not counted.
  mounted.view.setProps({
    dispatchTransaction(tr) {
      const applied = mounted.view.state.applyTransaction(tr);
      for (const appended of applied.transactions.slice(1)) {
        if (appended.docChanged) harness.appendedDocChanges += 1;
      }
      mounted.view.updateState(applied.state);
      if (harness.recording && tr.docChanged) {
        harness.seen.add(JSON.stringify(applied.state.doc.toJSON()));
      }
    },
  });

  return harness;
}

interface Finding {
  readonly seed: number;
  readonly start: string;
  readonly failure: Failure;
  readonly index: number;
  readonly ops: readonly FuzzOp[];
  readonly docBefore: unknown;
  readonly docAfter: unknown;
}

interface Smell {
  readonly seed: number;
  readonly index: number;
  readonly op: string;
  readonly count: number;
}

interface RunOutcome {
  readonly ops: FuzzOp[];
  readonly finding: Finding | null;
  readonly smells: Smell[];
  readonly notes: Map<string, string>;
}

interface RunOptions {
  readonly seed: number;
  readonly ops: readonly FuzzOp[] | null;
  readonly opCount: number;
  readonly onlyCheck?: string;
  readonly probeUndo: boolean;
}

function docJson(state: EditorState): string {
  return JSON.stringify(state.doc.toJSON());
}

// Derived from the seed and the step so a shrunk replay moves the window the same way.
function moveWindow(view: EditorView, seed: number, step: number): void {
  const live = liveStateOf(view.state);
  if (!live) return;
  const rng = makeRng(seed * 7919 + step * 104729 + 1);
  const model = live.ctx.model;
  if (model.count === 0) return;
  const last = Math.max(0, model.count - 1);
  const top = model.offsetOf(Math.floor(rng.next() * (last + 1))) - 5;
  view.updateState(view.state.apply(liveTransaction(view.state, { range: { top, bottom: top + 60 } })));
}

function pressUndo(view: EditorView): void {
  const event = new KeyboardEvent('keydown', { key: 'z', ctrlKey: true, bubbles: true, cancelable: true });
  view.someProp('handleKeyDown', (f) => f(view, event));
}

function runSequence(options: RunOptions): RunOutcome {
  const start = startFor(options.seed);
  const harness = mountHarness(start.blocks);
  const ctx: FuzzContext = { view: harness.view, registry: harness.registry };
  const rng: Rng = makeRng(options.seed * 2654435761);
  const recorded: FuzzOp[] = [];
  const smells: Smell[] = [];
  const notes = new Map<string, string>();

  const total = options.ops ? options.ops.length : options.opCount;

  try {
    for (let index = 0; index < total; index += 1) {
      if (WINDOWING) moveWindow(harness.view, options.seed, index);
      const op = options.ops ? options.ops[index] : generateOp(rng, ctx);
      recorded.push(op);

      const before = harness.view.state;
      const beforeJson = docJson(before);
      harness.appendedDocChanges = 0;

      let thrown: unknown = null;
      try {
        applyOp(ctx, op);
      } catch (error) {
        thrown = error;
      }

      if (thrown !== null) {
        const message = thrown instanceof Error ? thrown.message : String(thrown);
        const failure: Failure = {
          check: 'threw',
          klass: `threw:${message.replace(/\d+/g, 'N').slice(0, 160)}`,
          detail: message + (thrown instanceof Error && thrown.stack ? `\n${thrown.stack}` : ''),
        };
        if (!isSkipped(failure.klass) && (options.onlyCheck === undefined || options.onlyCheck === 'threw')) {
          return {
            ops: recorded,
            finding: {
              seed: options.seed,
              start: start.name,
              failure,
              index,
              ops: [...recorded],
              docBefore: before.doc.toJSON(),
              docAfter: harness.view.state.doc.toJSON(),
            },
            smells,
            notes,
          };
        }
        continue;
      }

      const observed = [
        ...runChecks(harness.view.state, harness.registry, harness.mapper),
        ...checkReservedHeights(harness.view, harness.registry),
        ...(WINDOWING ? checkWindowing(harness.view) : []),
        ...checkRangeLocalDecorations(harness.view.state),
      ];
      for (const failure of observed) {
        if (NON_BLOCKING.has(failure.check) && !notes.has(failure.klass)) {
          notes.set(failure.klass, `${describeOp(op)} -> ${failure.detail}`);
        }
      }
      const failures = observed.filter(
        (failure) =>
          !NON_BLOCKING.has(failure.check) &&
          !isSkipped(failure.klass) &&
          (options.onlyCheck === undefined || failure.check === options.onlyCheck),
      );
      if (failures.length > 0) {
        return {
          ops: recorded,
          finding: {
            seed: options.seed,
            start: start.name,
            failure: failures[0],
            index,
            ops: [...recorded],
            docBefore: before.doc.toJSON(),
            docAfter: harness.view.state.doc.toJSON(),
          },
          smells,
          notes,
        };
      }

      const afterJson = docJson(harness.view.state);
      const changed = afterJson !== beforeJson;

      if (op.kind === 'type' && harness.appendedDocChanges > 0) {
        smells.push({ seed: options.seed, index, op: describeOp(op), count: harness.appendedDocChanges });
      }

      if (options.probeUndo && changed && rng.chance(UNDO_PROBE_RATE)) {
        const after = harness.view.state;
        harness.recording = false;
        pressUndo(harness.view);
        const undone = docJson(harness.view.state);
        const undoneDoc: unknown = harness.view.state.doc.toJSON();
        harness.view.updateState(after);
        harness.recording = true;
        if (!harness.seen.has(undone)) {
          const difference = describeDifference(JSON.parse(beforeJson), undoneDoc);
          const failure: Failure = {
            check: 'undo',
            klass: `undo:${normalizeDifference(difference)}`,
            detail: `undo after ${describeOp(op)} produced a document no edit had ever produced; against the document before that operation: ${difference}`,
          };
          if (!isSkipped(failure.klass) && (options.onlyCheck === undefined || options.onlyCheck === 'undo')) {
            return {
              ops: recorded,
              finding: {
                seed: options.seed,
                start: start.name,
                failure,
                index,
                ops: [...recorded],
                docBefore: before.doc.toJSON(),
                docAfter: harness.view.state.doc.toJSON(),
              },
              smells,
              notes,
            };
          }
        }
      }
    }
  } finally {
    harness.destroy();
  }

  return { ops: recorded, finding: null, smells, notes };
}

function reproduces(seed: number, ops: readonly FuzzOp[], klass: string, check: string): boolean {
  const outcome = runSequence({ seed, ops, opCount: ops.length, onlyCheck: check, probeUndo: check === 'undo' });
  return outcome.finding?.failure.klass === klass;
}

// Operations are dropped back to front while the failure holds.
function shrink(finding: Finding): FuzzOp[] {
  let current = finding.ops.slice(0, finding.index + 1);
  const klass = finding.failure.klass;
  const check = finding.failure.check;
  let budget = SHRINK_BUDGET;

  let progress = true;
  while (progress && budget > 0) {
    progress = false;
    for (let i = current.length - 2; i >= 0 && budget > 0; i -= 1) {
      const candidate = [...current.slice(0, i), ...current.slice(i + 1)];
      budget -= 1;
      if (reproduces(finding.seed, candidate, klass, check)) {
        current = candidate;
        progress = true;
      }
    }
  }
  return current;
}

beforeAll(() => {
  // jsdom has no layout. These layout methods are stubbed.
  (document as Document & { elementFromPoint: () => Element | null }).elementFromPoint = () => null;
  Element.prototype.scrollIntoView = function scrollIntoView(): void {
    // no layout to scroll
  };
  const zeroRect = (): DOMRect =>
    ({
      x: 0, y: 0, width: 0, height: 0, top: 0, left: 0, right: 0, bottom: 0,
      toJSON: () => ({}),
    }) as DOMRect;
  const noRects = (): DOMRectList => [] as unknown as DOMRectList;
  Range.prototype.getClientRects = noRects;
  Range.prototype.getBoundingClientRect = zeroRect;
  Element.prototype.getClientRects = noRects;
});

afterEach(() => {
  document.body.replaceChildren();
});

interface Report {
  seeds: number;
  ops: number;
  classes: {
    klass: string;
    check: string;
    detail: string;
    seeds: number[];
    start: string;
    minimal: string[];
    docBefore: unknown;
    docAfter: unknown;
  }[];
  smells: Smell[];
  notes: { klass: string; seeds: number; example: string }[];
}

// Skipped rather than filtered so an unrun suite shows in the summary.
const gate = process.env.FUZZ_SEEDS ? describe : describe.skip;

gate('editor operation fuzzer', () => {
  it(
    'holds every document invariant across randomized user-like sequences',
    () => {
      const report: Report = { seeds: SEED_COUNT, ops: OP_COUNT, classes: [], smells: [], notes: [] };
      const byClass = new Map<string, Finding[]>();
      const smells: Smell[] = [];
      const noteSeeds = new Map<string, { seeds: number; example: string }>();

      for (let i = 0; i < SEED_COUNT; i += 1) {
        const seed = FIRST_SEED + i;
        const outcome = runSequence({ seed, ops: null, opCount: OP_COUNT, probeUndo: true });
        smells.push(...outcome.smells);
        for (const [klass, example] of outcome.notes) {
          const entry = noteSeeds.get(klass);
          if (entry) entry.seeds += 1;
          else noteSeeds.set(klass, { seeds: 1, example });
        }
        if (!outcome.finding) continue;
        const existing = byClass.get(outcome.finding.failure.klass);
        if (existing) existing.push(outcome.finding);
        else byClass.set(outcome.finding.failure.klass, [outcome.finding]);
      }

      for (const [klass, findings] of byClass) {
        const first = findings[0];
        const minimal = shrink(first);
        report.classes.push({
          klass,
          check: first.failure.check,
          detail: first.failure.detail,
          seeds: findings.map((f) => f.seed),
          start: first.start,
          minimal: minimal.map(describeOp),
          docBefore: first.docBefore,
          docAfter: first.docAfter,
        });
      }
      report.smells = smells.slice(0, 40);
      report.notes = [...noteSeeds].map(([klass, entry]) => ({ klass, seeds: entry.seeds, example: entry.example }));

      if (REPORT_PATH !== '') {
        fs.mkdirSync(path.dirname(REPORT_PATH), { recursive: true });
        fs.writeFileSync(REPORT_PATH, JSON.stringify(report, null, 2), 'utf8');
      }

      const summary = report.classes.map(
        (entry) =>
          `\n[${entry.check}] ${entry.klass}\n  seeds: ${entry.seeds.slice(0, 8).join(', ')}${entry.seeds.length > 8 ? ' ...' : ''} (${String(entry.seeds.length)} of ${String(SEED_COUNT)})\n  start: ${entry.start}\n  detail: ${entry.detail}\n  minimal: ${entry.minimal.join(' ; ')}`,
      );
      expect(
        summary.join('\n'),
        `${String(report.classes.length)} failure class(es); non-blocking notes: ${report.notes.map((n) => `${n.klass} x${String(n.seeds)}`).join(', ')}; repairs after plain typing: ${String(smells.length)}`,
      ).toBe('');
    },
    30 * 60 * 1000,
  );
});
