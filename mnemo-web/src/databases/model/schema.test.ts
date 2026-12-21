import { describe, expect, it } from 'vitest';

import vectors from './fixtures/schema-vectors.json';
import {
  decodePropertyElement,
  decodeSchema,
  decodeViewElement,
  liveProperties,
  orderedViews,
  propertyById,
  type SchemaElement,
  viewById,
  visiblePropertiesOf,
} from './schema';

function kinds(elements: readonly SchemaElement<unknown>[] | undefined): string[] | undefined {
  return elements?.map((element) => (element.kind === 'item' ? 'item' : 'raw'));
}

type PropertyVector = (typeof vectors.properties)[number];
type ViewVector = (typeof vectors.views)[number] & {
  filters?: { kind: string; hasValue?: boolean; value?: unknown }[];
  sorts?: string[];
  group?: unknown;
};

/** `SchemaVectorsTests.cs` uses the same vectors. */
describe('property vectors', () => {
  it.each(vectors.properties)('$name', (vector: PropertyVector & { options?: string[] }) => {
    const element = decodePropertyElement(vector.json);

    expect(element.kind === 'item').toBe(vector.valid);
    if (element.kind === 'raw') {
      expect(element.json).toBe(vector.json);
      return;
    }
    const { item } = element;
    expect(item.id).toBe(vector.id);
    if ('type' in vector) {
      expect(item.type).toBe(vector.type);
    }
    if ('deleted' in vector) {
      expect(item.deleted).toBe(vector.deleted);
    }
    if ('decimals' in vector) {
      expect(item.config?.decimals).toBe(vector.decimals);
    }
    if ('description' in vector) {
      expect(item.description).toBe(vector.description);
    }
    if ('currency' in vector) {
      expect(item.config?.currency).toBe(vector.currency);
      expect(item.config?.unit).toBe(vector.unit);
    }
    if (vector.options) {
      expect(kinds(item.config?.options)).toEqual(vector.options);
    }
  });
});

describe('view vectors', () => {
  it.each(vectors.views)('$name', (vector: ViewVector) => {
    const element = decodeViewElement(vector.json);

    expect(element.kind === 'item').toBe(vector.valid);
    if (element.kind === 'raw') {
      expect(element.json).toBe(vector.json);
      return;
    }
    const { item } = element;
    expect(item.id).toBe(vector.id);
    if ('layout' in vector) {
      expect(item.layout).toBe(vector.layout);
    }
    if ('order' in vector) {
      expect(item.order).toBe(vector.order);
    }
    if ('ownerBlockId' in vector) {
      expect(item.ownerBlockId).toBe(vector.ownerBlockId);
    }
    if ('visible' in vector) {
      expect(item.visible).toEqual(vector.visible);
    }
    if ('widths' in vector) {
      expect(item.widths).toEqual(vector.widths);
    }
    if ('calcs' in vector) {
      expect(item.calcs).toEqual(vector.calcs);
    }
    if ('showIcon' in vector) {
      expect(item.showIcon).toBe(vector.showIcon);
    }
    if ('group' in vector) {
      expect(item.group).toEqual(vector.group);
    } else {
      expect(item.group).toBeUndefined();
    }
    if (vector.filters) {
      expect(kinds(item.filters)).toEqual(vector.filters.map((filter) => filter.kind));
      item.filters?.forEach((filter, index) => {
        const expected = vector.filters?.[index];
        if (filter.kind === 'item' && expected) {
          expect(Object.hasOwn(filter.item, 'value')).toBe(expected.hasValue);
          if (expected.hasValue) {
            expect(filter.item.value).toEqual(expected.value);
          }
        }
      });
    }
    if (vector.sorts) {
      expect(kinds(item.sorts)).toEqual(vector.sorts);
    }
  });

  it('keeps a raw nested element as the very JSON it was found as', () => {
    const filter = { propertyId: 'p1' };
    const view = decodeViewElement({ id: 'v1', filters: [filter] });

    expect(view.kind === 'item' && view.item.filters?.[0]).toEqual({ kind: 'raw', json: filter });
    expect(view.kind === 'item' && view.item.filters?.[0]?.kind === 'raw' && view.item.filters[0].json).toBe(filter);
  });
});

const schema = decodeSchema({
  properties: [
    { id: 'title', type: 'title', name: 'Name' },
    { id: 'a', type: 'text' },
    { id: 'gone', type: 'text', deleted: true },
    { name: 'raw' },
    { id: 'b', type: 'number' },
  ],
  views: [
    { id: 'v3', order: 'b' },
    { id: 'raw', order: 5 },
    { id: 'v1', order: 'a' },
    { id: 'v2', order: 'a' },
    { id: 'v1', order: '0' },
    { id: 'v4' },
  ],
});

describe('decodeSchema', () => {
  it('keeps every element in its place, raw ones included', () => {
    expect(kinds(schema.properties)).toEqual(['item', 'item', 'item', 'raw', 'item']);
    expect(kinds(schema.views)).toEqual(['item', 'raw', 'item', 'item', 'item', 'item']);
  });

  it('reads anything that is not an array as empty', () => {
    expect(decodeSchema({ properties: null, views: 'x' })).toEqual({ properties: [], views: [] });
  });
});

describe('schema helpers', () => {
  it('finds a property by id, deleted ones included, and never a raw one', () => {
    expect(propertyById(schema, 'gone')?.deleted).toBe(true);
    expect(propertyById(schema, 'b')?.type).toBe('number');
    expect(propertyById(schema, 'nope')).toBeUndefined();
  });

  it('lists the live properties in schema order', () => {
    expect(liveProperties(schema).map((property) => property.id)).toEqual(['title', 'a', 'b']);
  });

  it('finds a view by id and not a raw one', () => {
    expect(viewById(schema, 'v3')?.id).toBe('v3');
    expect(viewById(schema, 'raw')).toBeUndefined();
  });

  it('shows every live property with the title first when a view has no visible list', () => {
    const reordered = decodeSchema({
      properties: [{ id: 'a', type: 'text' }, { id: 'title', type: 'title' }, { id: 'x', deleted: true }],
      views: [],
    });

    expect(visiblePropertiesOf({ id: 'v' }, reordered).map((property) => property.id)).toEqual(['title', 'a']);
  });

  it('shows the visible list in its order, skipping unknown, deleted and repeated ids', () => {
    const shown = visiblePropertiesOf({ id: 'v', visible: ['b', 'nope', 'gone', 'title', 'b'] }, schema);

    expect(shown.map((property) => property.id)).toEqual(['b', 'title']);
  });

  it('shows nothing for an empty visible list', () => {
    expect(visiblePropertiesOf({ id: 'v', visible: [] }, schema)).toEqual([]);
  });
});

describe('orderedViews', () => {
  it('sorts by order, ties by position, leaves out raw views and keeps the first of a repeated id', () => {
    expect(orderedViews(schema).map((view) => view.id)).toEqual(['v4', 'v1', 'v2', 'v3']);
  });

  it('compares order by code unit, not by locale', () => {
    const upper = decodeSchema({ properties: [], views: [{ id: 'x', order: 'a' }, { id: 'y', order: 'B' }] });

    expect(orderedViews(upper).map((view) => view.id)).toEqual(['y', 'x']);
  });
});
