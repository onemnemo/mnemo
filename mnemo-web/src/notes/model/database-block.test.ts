import { describe, expect, it } from 'vitest';
import fixtureText from './fixtures/database-block.json?raw';
import { parseBlock, parseBlocks, serializeBlocks } from './wire';

/**
 * Key-sorted stringify. The two writers order a block's keys differently and only the values must match byte for
 * byte.
 */
function canonical(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null';
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  const entries = Object.entries(value as Record<string, unknown>).sort(([a], [b]) =>
    a < b ? -1 : a > b ? 1 : 0,
  );
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`).join(',')}}`;
}

const stored: unknown = JSON.parse(fixtureText);

describe('a stored note with a database block', () => {
  it('reads the block as a Database with its id', () => {
    const blocks = parseBlocks(stored);

    expect(blocks.map((b) => b.type)).toEqual(['Text', 'Database', 'Text']);
    expect(blocks[1].payload).toEqual({
      kind: 'database',
      databaseId: '7d1c0a52-4a43-4d1e-9a52-0f9d6a5a1b11',
    });
  });

  it('writes the same values it read', () => {
    expect(canonical(serializeBlocks(parseBlocks(stored)))).toBe(canonical(stored));
  });

  it('reads the type from its ordinal and the payload kind in any case', () => {
    const block = parseBlock({
      id: 'a',
      type: 21,
      order: 0,
      spans: [],
      payload: { kind: 'Database', databaseId: 'x' },
      meta: {},
    });

    expect(block.type).toBe('Database');
    expect(block.payload).toEqual({ kind: 'database', databaseId: 'x' });
  });

  it('reads a missing or mistyped id as an empty id', () => {
    for (const payload of [{ kind: 'database' }, { kind: 'database', databaseId: 7 }]) {
      const block = parseBlock({ id: 'a', type: 'Database', order: 0, spans: [], payload, meta: {} });
      expect(block.payload).toEqual({ kind: 'database', databaseId: '' });
    }
  });
});
