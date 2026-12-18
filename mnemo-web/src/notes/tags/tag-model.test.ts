import { describe, expect, it } from 'vitest';

import { hasTag, normalizeTag, replaceTag, sameTag, tagCounts } from './tag-model';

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

describe('replaceTag', () => {
  it('renames in place, drops a removed tag and does not repeat a tag it merges into', () => {
    expect(replaceTag(['math', 'art'], 'Math', 'maths')).toEqual(['maths', 'art']);
    expect(replaceTag(['math', 'art'], 'math', 'MATH')).toEqual(['MATH', 'art']);
    expect(replaceTag(['math', 'art'], 'math', null)).toEqual(['art']);
    expect(replaceTag(['math', 'art'], 'math', 'art')).toEqual(['art']);
  });
});

describe('normalizeTag', () => {
  it('trims and drops one leading hash', () => {
    expect(normalizeTag('  #Math ')).toBe('Math');
    expect(normalizeTag('#')).toBe('');
    expect(normalizeTag('a#b')).toBe('a#b');
  });
});

describe('sameTag', () => {
  it('ignores case', () => {
    expect(sameTag('Math', 'math')).toBe(true);
    expect(sameTag('Math', 'Maths')).toBe(false);
  });

  it('is what hasTag compares by', () => {
    expect(hasTag({ tags: ['Math'] }, 'MATH')).toBe(true);
    expect(hasTag({ tags: undefined as unknown as string[] }, 'math')).toBe(false);
  });
});
