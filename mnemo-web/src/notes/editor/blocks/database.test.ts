// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { DOMParser as PMDOMParser, DOMSerializer } from 'prosemirror-model';

import { createEditorSchema } from '../schema';

const { schema } = createEditorSchema();

describe('database DOM round trip', () => {
  it('re-parses its own serialized markup and keeps the database id', () => {
    const docNode = schema.nodes.doc.create(null, [schema.nodes.database.create({ databaseId: 'db-42' })]);
    const container = document.createElement('div');
    container.appendChild(DOMSerializer.fromSchema(schema).serializeFragment(docNode.content, { document }));
    expect(container.querySelector('div[data-database-id="db-42"]')).not.toBeNull();

    const round = PMDOMParser.fromSchema(schema).parse(container).firstChild!;
    expect(round.type.name).toBe('database');
    expect(round.attrs.databaseId).toBe('db-42');
  });
});
