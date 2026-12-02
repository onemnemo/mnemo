import { describe, expect, it } from 'vitest';
import { Node as PMNode } from 'prosemirror-model';
import fixtureText from '../../model/fixtures/database-block.json?raw';
import { parseBlock, parseBlocks, serializeBlocks } from '../../model/wire';
import { createEditorSchema } from '../schema';
import { createMarkdownSerializer } from './serialize-markdown';
import { createDocumentMapper } from './document';

const { schema, registry, inline } = createEditorSchema();
const mapper = createDocumentMapper(schema, registry);

const stored: unknown = JSON.parse(fixtureText);

function canonical(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null';
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  const entries = Object.entries(value as Record<string, unknown>).sort(([a], [b]) =>
    a < b ? -1 : a > b ? 1 : 0,
  );
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`).join(',')}}`;
}

describe('a note that holds a database block', () => {
  it('opens in the editor', () => {
    const result = mapper.toDoc(parseBlocks(stored));

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const node = result.doc.child(1);
    expect(node.type.name).toBe('database');
    expect(node.attrs.databaseId).toBe('7d1c0a52-4a43-4d1e-9a52-0f9d6a5a1b11');
  });

  it('is written back unchanged by an autosave', () => {
    const result = mapper.toDoc(parseBlocks(stored));
    if (!result.ok) throw new Error(`quarantined: ${result.reason.message}`);
    const json = result.doc.toJSON() as Parameters<typeof PMNode.fromJSON>[1];
    const restored = PMNode.fromJSON(schema, json);
    restored.check();

    expect(canonical(serializeBlocks(mapper.fromDoc(restored)))).toBe(canonical(stored));
  });

  it('keeps its id when the block is the only one in the note', () => {
    const block = parseBlock({
      id: 'a',
      sid: 'aaaaa',
      type: 'Database',
      order: 0,
      spans: [],
      payload: { kind: 'database', databaseId: 'db-1' },
      meta: {},
    });
    const result = mapper.toDoc([block]);
    if (!result.ok) throw new Error(`quarantined: ${result.reason.message}`);

    expect(mapper.fromDoc(result.doc)[0].payload).toEqual({ kind: 'database', databaseId: 'db-1' });
  });

  it('is refused when the payload is another kind', () => {
    const block = parseBlock({
      id: 'a',
      sid: 'aaaaa',
      type: 'Database',
      order: 0,
      spans: [],
      payload: { kind: 'page', referenceNoteId: 'n' },
      meta: {},
    });
    const result = mapper.toDoc([block]);

    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.reason.kind).toBe('invalid-shape');
  });
});

describe('the database block module', () => {
  it('owns the Database wire type and declares the id attribute', () => {
    const module = registry.byWireType.get('Database');

    expect(module?.nodeName).toBe('database');
    expect(schema.nodes.database.spec.attrs).toHaveProperty('databaseId');
    expect(schema.nodes.database.spec.holdsCaret).toBe(false);
  });

  it('writes nothing to markdown and projects no text', () => {
    const result = mapper.toDoc(parseBlocks(stored));
    if (!result.ok) throw new Error('quarantined');
    const node = result.doc.child(1);
    const module = registry.byWireType.get('Database');

    expect(createMarkdownSerializer(registry, inline).document(schema.nodes.doc.create(null, [node]))).toBe('');
    expect(module?.project.plainText(node)).toBe('');
    expect(module?.project.aiSegments(node)).toEqual([]);
  });
});
