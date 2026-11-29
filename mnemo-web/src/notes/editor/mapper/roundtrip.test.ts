import { describe, expect, it } from 'vitest';
import { Node as PMNode, Schema } from 'prosemirror-model';
import { createEditorSchema } from '../schema';
import { createDocumentMapper } from './document';
import { scaleFixture, structuralFixtures } from './fixtures';
import { generateFixtures } from './generate';
import { parseBlock, serializeBlock } from '../../model/wire';
import type { Block } from '../../model/types';

function canonical(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null';
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  const entries = Object.entries(value as Record<string, unknown>).sort(([a], [b]) =>
    a < b ? -1 : a > b ? 1 : 0,
  );
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`).join(',')}}`;
}

function wireBytes(blocks: readonly Block[]): string {
  return canonical(blocks.map(serializeBlock));
}

const { schema, registry } = createEditorSchema();
const mapper = createDocumentMapper(schema, registry);

function cycle(blocks: readonly Block[]): Block[] {
  const result = mapper.toDoc(blocks);
  if (!result.ok) throw new Error(`quarantined: ${result.reason.message}`);
  result.doc.check();

  const json = result.doc.toJSON() as unknown;
  const restored = PMNode.fromJSON(schema, json as Parameters<typeof PMNode.fromJSON>[1]);
  restored.check();

  return mapper.fromDoc(restored);
}

describe('block <-> document round trip', () => {
  for (const fixture of structuralFixtures()) {
    it(`preserves "${fixture.name}" across three cycles`, () => {
      const first = cycle(fixture.blocks);
      const second = cycle(first);
      const third = cycle(second);

      expect(wireBytes(second)).toBe(wireBytes(first));
      expect(wireBytes(third)).toBe(wireBytes(first));
    });

    it(`keeps every short id stable in "${fixture.name}"`, () => {
      const sidsOf = (blocks: readonly Block[]): string[] => {
        const out: string[] = [];
        const walk = (list: readonly Block[]) => {
          for (const b of list) {
            out.push(b.sid);
            if (b.children) walk(b.children);
          }
        };
        walk(blocks);
        return out;
      };

      const before = cycle(fixture.blocks);
      const after = cycle(before);
      expect(sidsOf(after)).toEqual(sidsOf(before));
      expect(sidsOf(before).every((s) => s.length > 0)).toBe(true);
    });
  }

  it('survives the JSON hop the persistence layer actually performs', () => {
    for (const fixture of structuralFixtures()) {
      const parsed = fixture.blocks.map((b) => parseBlock(JSON.parse(JSON.stringify(serializeBlock(b)))));
      const once = cycle(parsed);
      const twice = cycle(once);
      expect(wireBytes(twice), fixture.name).toBe(wireBytes(once));
    }
  });

  it('round-trips a 10,000 block document', () => {
    const fixture = scaleFixture(10_000);
    const first = cycle(fixture.blocks);
    const second = cycle(first);
    expect(wireBytes(second)).toBe(wireBytes(first));
  });
});

describe('quarantine', () => {
  it('refuses a two-column block with the wrong number of cells', () => {
    const [twoColumn] = structuralFixtures().find((f) => f.name.startsWith('two-column'))!.blocks;
    const broken: Block = { ...twoColumn, children: [twoColumn.children![0]] };
    const result = mapper.toDoc([broken]);

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.reason.kind).toBe('invalid-shape');
    expect(result.blocks).toEqual([broken]);
  });

  it('refuses an unknown wire type rather than degrading it to a paragraph', () => {
    const block = structuralFixtures()[0].blocks[0];
    const result = mapper.toDoc([{ ...block, type: 'NotARealType' as Block['type'] }]);

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.reason.kind).toBe('unknown-type');
    expect(result.blocks).toHaveLength(1);
  });

  const storedText = {
    id: 'b1',
    sid: 'aaaaa',
    type: 'Text',
    order: 0,
    spans: [{ kind: 'text', text: 'hello' }],
    payload: { kind: 'empty' },
    meta: {},
  };

  it('refuses a stored block whose type this build does not know', () => {
    const result = mapper.toDoc([parseBlock({ ...storedText, type: 'Timeline' })]);

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.reason.kind).toBe('unknown-type');
  });

  it('refuses a stored block whose payload kind this build does not know', () => {
    const result = mapper.toDoc([parseBlock({ ...storedText, payload: { kind: 'timeline', start: 1969 } })]);

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.reason.kind).toBe('invalid-shape');
  });
});

describe('negative controls', () => {
  function cycleWith(mutate: (nodes: Record<string, unknown>, marks: Record<string, unknown>) => void) {
    const base = createEditorSchema();
    const nodes = JSON.parse(JSON.stringify(base.registry.nodeSpecs)) as Record<string, unknown>;
    const marks = JSON.parse(JSON.stringify(base.registry.markSpecs)) as Record<string, unknown>;
    mutate(nodes, marks);

    // Specs survive a JSON clone as data only so toDOM and parseDOM are lost.
    const broken = new Schema({ nodes, marks } as ConstructorParameters<typeof Schema>[0]);
    const brokenMapper = createDocumentMapper(broken, base.registry);

    return (blocks: readonly Block[]): Block[] => {
      const result = brokenMapper.toDoc(blocks);
      if (!result.ok) throw new Error(`quarantined: ${result.reason.message}`);
      const json = result.doc.toJSON() as unknown;
      const restored = PMNode.fromJSON(broken, json as Parameters<typeof PMNode.fromJSON>[1]);
      return brokenMapper.fromDoc(restored);
    };
  }

  it('goes red when the meta attr declaration is removed', () => {
    const blocks = structuralFixtures().find((f) => f.name.startsWith('meta keys'))!.blocks;
    const brokenCycle = cycleWith((nodes) => {
      const paragraph = nodes.paragraph as { attrs: Record<string, unknown> };
      delete paragraph.attrs.meta;
    });
    expect(wireBytes(brokenCycle(blocks))).not.toBe(wireBytes(cycle(blocks)));
  });

  it('goes red when the sid attr declaration is removed', () => {
    const blocks = structuralFixtures()[0].blocks;
    const brokenCycle = cycleWith((nodes) => {
      const paragraph = nodes.paragraph as { attrs: Record<string, unknown> };
      delete paragraph.attrs.sid;
    });
    expect(wireBytes(brokenCycle(blocks))).not.toBe(wireBytes(cycle(blocks)));
  });

  it("goes red when the link mark's href attr declaration is removed", () => {
    const blocks = structuralFixtures()[0].blocks;
    const brokenCycle = cycleWith((_nodes, marks) => {
      const link = marks.link as { attrs: Record<string, unknown> };
      delete link.attrs.href;
    });
    expect(wireBytes(brokenCycle(blocks))).not.toBe(wireBytes(cycle(blocks)));
  });

  it('writes document position as the order on the first cycle, whatever was stored', () => {
    const blocks = structuralFixtures().find((f) => f.name.startsWith('order values'))!.blocks;
    expect(blocks.map((b) => b.order)).toEqual([40, 10, 30]);
    expect(cycle(blocks).map((b) => b.order)).toEqual([0, 1, 2]);
  });
});

describe('block <-> document round trip (generated)', () => {
  for (const fixture of generateFixtures(50, 12345)) {
    it(`preserves "${fixture.name}" across three cycles`, () => {
      const first = cycle(fixture.blocks);
      const second = cycle(first);
      const third = cycle(second);

      expect(wireBytes(second)).toBe(wireBytes(first));
      expect(wireBytes(third)).toBe(wireBytes(first));
    });
  }
});
