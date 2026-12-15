import { describe, expect, it } from 'vitest';

import { getIconMarkup } from '@/components/icon/icon-registry';
import { editorSchema } from '../schema';

describe('slash row icons', () => {
  it('every row of the registry has an icon the menu can draw as markup', () => {
    const blank = editorSchema()
      .registry.slash.filter((entry) => getIconMarkup(entry.icon) === null)
      .map((entry) => `${entry.nodeName}: ${entry.label} (${entry.icon})`);
    expect(blank).toEqual([]);
  });
});
