import { useQueryClient } from '@tanstack/react-query';

import { apiFetch } from '@/api/client';
import type { NoteSummaryDto } from '@/api/types';
import { useT } from '@/i18n/useT';
import { useDecksQuery } from '@/flashcards/api';
import { invalidateLibrary } from '@/library/keys';
import { invalidateNote, invalidateNoteLibrary, noteKey, noteListKey, useNotesQuery } from '@/notes/api';
import { syncNoteMetadata } from '@/notes/metadata-cache';
import { toast } from '@/stores/toast';

import { getTagColours, hueOfTag, setTagColour } from './tag-colours';
import { hasTag, sameTag } from './tag-model';

/** Where a tag was on one page, so an undo puts it back in the same place and spelling. */
export interface TagPlace {
  noteId: string;
  index: number;
  tag: string;
}

const post = <T>(path: string, body: unknown) =>
  apiFetch<T>(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

/**
 * The colours after a rename. The tag keeps the colour it is drawn in, picked or not. Renaming into a tag that
 * already exists keeps that tag's colour. Decks keep their tags, so a deck that still has the old name keeps its
 * colour too.
 */
export function moveTagColour(from: string, to: string, pageTags: readonly string[], deckTags: readonly string[]) {
  const merges = [...pageTags, ...deckTags].some((tag) => sameTag(tag, to) && !sameTag(tag, from));
  if (!merges) setTagColour(to, hueOfTag(from, getTagColours()));
  const deckKeeps = deckTags.some((tag) => sameTag(tag, from));
  if (!sameTag(from, to) && !deckKeeps) setTagColour(from, null);
}

/**
 * Changes a tag on every page that has it. Each change is one request that the Host runs in one transaction, so
 * it lands on every page or on none, and it leaves the pages' edit times alone.
 */
export function useTagEverywhere() {
  const t = useT();
  const client = useQueryClient();
  const notes = useNotesQuery();
  const decks = useDecksQuery();

  const pagesWith = (tag: string): NoteSummaryDto[] => (notes.data ?? []).filter((note) => hasTag(note, tag));

  /** Refreshes the lists, and copies the new tags onto the open pages that changed instead of reading them again. */
  const refresh = async (ids: readonly string[]) => {
    invalidateLibrary(client);
    await invalidateNoteLibrary(client);
    await Promise.all(
      ids.map((id) => (syncNoteMetadata(client, noteListKey, noteKey(id), id) ? undefined : invalidateNote(client, id))),
    );
  };

  const failed = () => toast.warning(t('Notes', 'TagChangeFailed'));

  /** True when the tag was renamed. */
  const rename = async (from: string, to: string): Promise<boolean> => {
    const pageTags = (notes.data ?? []).flatMap((note) => note.tags ?? []);
    const deckTags = (decks.data ?? []).flatMap((deck) => deck.tags);
    try {
      const { noteIds } = await post<{ noteIds: string[] }>('/notes/tags/rename', { from, to });
      moveTagColour(from, to, pageTags, deckTags);
      await refresh(noteIds);
      return true;
    } catch {
      failed();
      await refresh([]);
      return false;
    }
  };

  /** The places it took the tag from, or null when it failed and nothing changed. */
  const remove = async (tag: string): Promise<TagPlace[] | null> => {
    try {
      const { places } = await post<{ places: TagPlace[] }>('/notes/tags/remove', { tag });
      await refresh(places.map((place) => place.noteId));
      return places;
    } catch {
      failed();
      await refresh([]);
      return null;
    }
  };

  const restore = async (places: readonly TagPlace[]) => {
    try {
      const { noteIds } = await post<{ noteIds: string[] }>('/notes/tags/restore', { places });
      await refresh(noteIds);
    } catch {
      failed();
      await refresh([]);
    }
  };

  return { pagesWith, rename, remove, restore };
}
