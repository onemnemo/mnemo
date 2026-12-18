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

/**
 * The list after a tag is renamed, or removed when `to` is null. Renaming into a tag already in the list keeps the
 * existing one.
 */
export function replaceTag(tags: readonly string[], from: string, to: string | null): string[] {
  const kept = tags.filter((tag) => !sameTag(tag, from));
  const merges = to !== null && kept.some((tag) => sameTag(tag, to));
  if (to === null || merges) return kept;
  return tags.map((tag) => (sameTag(tag, from) ? to : tag));
}

export function hasTag(note: Pick<NoteSummaryDto, 'tags'>, tag: string): boolean {
  return (note.tags ?? []).some((t) => sameTag(t, tag));
}

/**
 * This page's tags in page order followed by the rest by name. While typing, names that start with the text come
 * first.
 */
export function pickerOptions(all: readonly TagCount[], current: readonly string[], query: string): TagCount[] {
  const needle = query.toLowerCase();
  const place = (entry: TagCount) => {
    const at = current.findIndex((tag) => sameTag(tag, entry.tag));
    return at === -1 ? Number.MAX_SAFE_INTEGER : at;
  };
  const byName = (a: TagCount, b: TagCount) => a.tag.localeCompare(b.tag);
  if (!needle) {
    return [...all].sort((a, b) => place(a) - place(b) || byName(a, b));
  }
  const starts = (entry: TagCount) => entry.tag.toLowerCase().startsWith(needle);
  return all
    .filter((entry) => entry.tag.toLowerCase().includes(needle))
    .sort((a, b) => Number(starts(b)) - Number(starts(a)) || byName(a, b));
}
