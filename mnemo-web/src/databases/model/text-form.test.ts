import { describe, expect, it } from 'vitest';

import { decodeCell } from './cell';
import vectors from './fixtures/value-vectors.json';
import { PROPERTY_TYPE_NAMES } from './registry';
import { decodePropertyElement } from './schema';
import { textForm } from './text-form';

describe('text form vectors', () => {
  it.each(vectors.text)('$name', ({ property, row, expected }) => {
    const element = decodePropertyElement(property);
    if (element.kind !== 'item') throw new Error('unreadable property');
    const values = Object.fromEntries(Object.entries(row.values).map(([id, json]) => [id, decodeCell(json)]));

    expect(textForm({ ...row, values }, element.item)).toBe(expected);
  });

  it('covers every type', () => {
    const types = new Set(vectors.text.map((vector) => vector.property.type));
    for (const type of PROPERTY_TYPE_NAMES) expect(types.has(type)).toBe(true);
  });
});
