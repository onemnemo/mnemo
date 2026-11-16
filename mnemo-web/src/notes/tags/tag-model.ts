import type { NoteSummaryDto } from '@/api/types';

export interface TagCount {
  tag: string;
  count: number;
}

/** Every tag across the pages with how many pages carry it, most used first. Case-insensitive, keeping the first spelling seen. */
export function tagCounts(notes: readonly Pick<NoteSummaryDto, 'tags'>[]): TagCount[] {
  const counts = new Map<string, TagCount>();
  for (const note of notes) {
    for (const tag of note.tags ?? []) {
      const entry = counts.get(tag.toLowerCase());
      if (entry) entry.count += 1;
      else counts.set(tag.toLowerCase(), { tag, count: 1 });
    }
  }
  return [...counts.values()].sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag));
}

export function hasTag(note: Pick<NoteSummaryDto, 'tags'>, tag: string): boolean {
  return (note.tags ?? []).some((t) => t.toLowerCase() === tag.toLowerCase());
}
