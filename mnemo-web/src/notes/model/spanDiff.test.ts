/// <reference types="node" />

// Regenerate the fixture with Mnemo.SpanFixtureGen only when behaviour changes on purpose.

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { describe, expect, it } from 'vitest';

import { applyAutoLink } from './autolink';
import {
  applyFormat,
  applyTextEdit,
  forceSubSup,
  rangeHasFormat,
  replaceRange,
  sliceSpans,
  splitAt,
  type InlineFormat,
} from './format';
import { caretLength, flattenDisplay, flattenForCaret, normalizeSpans } from './spans';
import type { InlineSpan } from './types';
import { parseSpans } from './wire';

interface FixtureCase {
  index: number;
  op: string;
  spans: unknown[];
  args: Record<string, unknown>;
  expected: { spans?: unknown[]; value?: string | number | boolean };
}

interface Fixture {
  seed: number;
  casesPerOp: number;
  operations: string[];
  caseCount: number;
  cases: FixtureCase[];
}

const fixturePath = path.resolve(import.meta.dirname, 'fixtures/span-diff.json.gz');
const fixtureJson = zlib.gunzipSync(fs.readFileSync(fixturePath)).toString('utf-8');
const fixture: Fixture = JSON.parse(fixtureJson);

type OpResult = InlineSpan[] | string | number | boolean;

function runOp(c: FixtureCase): OpResult {
  const spans = parseSpans(c.spans);
  const start = c.args.start as number;
  const end = c.args.end as number;
  const kind = c.args.kind as InlineFormat;
  const color = (c.args.color as string | null | undefined) ?? null;

  switch (c.op) {
    case 'normalizeSpans':
      return normalizeSpans(spans);
    case 'flattenDisplay':
      return flattenDisplay(spans);
    case 'flattenForCaret':
      return flattenForCaret(spans);
    case 'caretLength':
      return caretLength(spans);
    case 'sliceSpans':
      return sliceSpans(spans, start, end);
    case 'splitAt':
      return splitAt(spans, start, end);
    case 'rangeHasFormat':
      return rangeHasFormat(spans, start, end, kind, color);
    case 'replaceRange':
      return replaceRange(spans, start, end, parseSpans(c.args.insertion as unknown[]));
    case 'forceSubSup':
      return forceSubSup(spans, start, end, c.args.sub as boolean, c.args.sup as boolean);
    case 'applyFormat':
      return applyFormat(spans, start, end, kind, color);
    case 'applyTextEdit':
      return applyTextEdit(spans, c.args.oldText as string, c.args.newText as string);
    case 'applyAutoLink':
      return applyAutoLink(spans);
    default:
      throw new Error(`differential fixture: unknown op "${c.op}"`);
  }
}

function expectedValue(c: FixtureCase): OpResult {
  return c.expected.spans !== undefined ? parseSpans(c.expected.spans) : c.expected.value!;
}

// applyEquation builds latex from display text rather than caret space.
const KNOWN_DIVERGENT_CASES: ReadonlyMap<number, string> = new Map([
  [4606, 'applyEquation uses flattenDisplay instead of the caret-space flatten'],
  [4884, 'applyEquation uses flattenDisplay instead of the caret-space flatten'],
]);

function diagnose(c: FixtureCase, actual: OpResult, expected: OpResult, cause: unknown): never {
  throw new Error(
    [
      `Differential mismatch: case ${c.index} (op="${c.op}", fixture seed=${fixture.seed})`,
      `input spans: ${JSON.stringify(c.spans)}`,
      `args: ${JSON.stringify(c.args)}`,
      `expected (from C#): ${JSON.stringify(expected)}`,
      `actual (from TS):   ${JSON.stringify(actual)}`,
      `regenerate with: dotnet run --project Mnemo.SpanFixtureGen -p:OutDir=<scratch>\\`,
    ].join('\n'),
    { cause },
  );
}

describe(`inline-span differential vs Mnemo.Core (seed ${fixture.seed}, ${fixture.caseCount} cases)`, () => {
  it('fixture header is well-formed', () => {
    expect(fixture.cases.length).toBe(fixture.caseCount);
    expect(fixture.caseCount).toBeGreaterThanOrEqual(1000);
  });

  const byOp = new Map<string, FixtureCase[]>();
  for (const c of fixture.cases) {
    const list = byOp.get(c.op) ?? [];
    list.push(c);
    byOp.set(c.op, list);
  }

  for (const op of fixture.operations) {
    const cases = byOp.get(op) ?? [];
    describe(`${op} (${cases.length} cases)`, () => {
      it.each(cases)('case $index', (c) => {
        const knownReason = KNOWN_DIVERGENT_CASES.get(c.index);
        if (knownReason !== undefined) {
          if (c.op !== 'applyFormat' || c.args.kind !== 'equation') {
            throw new Error(
              `case ${c.index} is allowlisted as the equation divergence but is op="${c.op}" ` +
                `kind="${String(c.args.kind)}" -- the fixture changed shape under this index; ` +
                `update or remove the allowlist entry rather than let it cover a different case`,
            );
          }
          const actual = runOp(c);
          const expected = expectedValue(c);
          expect(
            actual,
            `case ${c.index} now matches C# -- remove its KNOWN_DIVERGENT_CASES entry (${knownReason})`,
          ).not.toEqual(expected);
          return;
        }

        const actual = runOp(c);
        const expected = expectedValue(c);
        try {
          expect(actual).toEqual(expected);
        } catch (err) {
          diagnose(c, actual, expected, err);
        }
      });
    });
  }
});
