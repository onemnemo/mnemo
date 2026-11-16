import { describe, expect, it } from 'vitest';

import { tagCounts } from './tag-model';

describe('tagCounts', () => {
  it('counts pages per tag ignoring case, most used first', () => {
    const counts = tagCounts([{ tags: ['Math', 'bio'] }, { tags: ['math'] }, { tags: undefined as unknown as string[] }, { tags: ['bio', 'art'] }]);
    expect(counts).toEqual([
      { tag: 'bio', count: 2 },
      { tag: 'Math', count: 2 },
      { tag: 'art', count: 1 },
    ]);
  });
});
