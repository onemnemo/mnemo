// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { buildNoteEditState } from '../../edit/build-edit-state';
import { block, resetFixtureIds, span } from '../mapper/fixtures';
import { blockHash } from './hash';

function topLevel(...blocks: ReturnType<typeof block>[]) {
  const built = buildNoteEditState(blocks);
  if (!built.ok) throw new Error('fixture did not build');
  const nodes: ReturnType<typeof built.state.doc.child>[] = [];
  built.state.doc.forEach((child) => nodes.push(child));
  return nodes;
}

describe('blockHash', () => {
  it('is the same for equal content and differs when text, type or marks change', () => {
    resetFixtureIds();
    const [a] = topLevel(block('Text', [span('hello')]));
    resetFixtureIds();
    const [same, other, bold, heading] = topLevel(
      block('Text', [span('hello')]),
      block('Text', [span('hellp')]),
      block('Text', [span('hello', { bold: true })]),
      block('Heading2', [span('hello')]),
    );
    expect(blockHash(same)).toBe(blockHash(a));
    expect(new Set([blockHash(a), blockHash(other), blockHash(bold), blockHash(heading)]).size).toBe(4);
  });

  it('is an unsigned 32-bit value', () => {
    const [node] = topLevel(block('Text', [span('x')]));
    const hash = blockHash(node);
    expect(Number.isInteger(hash)).toBe(true);
    expect(hash).toBeGreaterThanOrEqual(0);
    expect(hash).toBeLessThan(2 ** 32);
  });

  it('differs when only the style of an inline atom changes', () => {
    const eq = (bold: boolean) => ({
      kind: 'equation' as const,
      latex: 'x',
      style: { ...span('').style, bold },
    });
    resetFixtureIds();
    const [plain] = topLevel(block('Text', [span('a '), eq(false)]));
    resetFixtureIds();
    const [bold] = topLevel(block('Text', [span('a '), eq(true)]));
    expect(blockHash(plain)).not.toBe(blockHash(bold));
  });
});
