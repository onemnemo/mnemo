import type { NoteSummaryDto } from '@/api/types';

export interface TagCount {
  tag: string;
  count: number;
}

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

export function normalizeTag(raw: string): string {
  return raw.trim().replace(/^#/, '');
}

export function sameTag(a: string, b: string): boolean {
  return a.toLowerCase() === b.toLowerCase();
}

export function hasTag(note: Pick<NoteSummaryDto, 'tags'>, tag: string): boolean {
  return (note.tags ?? []).some((t) => sameTag(t, tag));
}
