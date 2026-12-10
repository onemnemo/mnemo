// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { block, span } from '../editor/mapper/fixtures';
import { blocksJsonText, serializeBlocks } from './wire';

describe('blocksJsonText', () => {
  it('writes the same JSON as stringifying the blocks, and reuses unchanged blocks', () => {
    const first = [block('Heading1', [span('Title', { bold: true })]), block('Text', [span('a "quoted" line\n')]), block('NumberedList', [span('one')])];
    const wire = serializeBlocks(first);
    expect(blocksJsonText(wire)).toBe(JSON.stringify(wire));
    expect(serializeBlocks(first)[1]).toBe(wire[1]);

    const edited = [first[0], block('Text', [span('changed')]), first[2]];
    const next = serializeBlocks(edited);
    expect(next[0]).toBe(wire[0]);
    expect(blocksJsonText(next)).toBe(JSON.stringify(next));
    expect(blocksJsonText([])).toBe('[]');
  });
});
