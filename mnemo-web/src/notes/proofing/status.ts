/**
 * The host resolves the active set so every caller reads `status.active`. Writes invalidate the shared key prefix.
 */

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { createProofingClient, type ProofingClient } from './client';
import type { NoteIgnores, PersonalWords, ProofingStatus } from './types';

export const PROOFING_STATUS_KEY = ['proofing', 'status'] as const;
export const PROOFING_PERSONAL_KEY = ['proofing', 'personal'] as const;
export const PROOFING_IGNORES_KEY = ['proofing', 'ignores'] as const;

/** Tests build their own client rather than reaching for this one. */
export const proofingClient: ProofingClient = createProofingClient();

const NO_LANGUAGES: readonly string[] = [];

export function useProofingStatus(noteId?: string) {
  return useQuery({
    queryKey: [...PROOFING_STATUS_KEY, noteId ?? 'global'],
    queryFn: ({ signal }) => proofingClient.status(noteId ?? null, signal),
    // Polls while a dictionary is loading so it is picked up without a reload.
    refetchInterval: (query) => (isLoadingEffective(query.state.data) ? 2000 : false),
  });
}

export function useProofingPersonalWords(enabled = true) {
  return useQuery({
    queryKey: PROOFING_PERSONAL_KEY,
    queryFn: ({ signal }) => proofingClient.personal(signal),
    enabled,
  });
}

/**
 * Its own list is used if it overrides the defaults otherwise the global active set. Languages still loading are included.
 */
export function effectiveLanguages(status: ProofingStatus | undefined): readonly string[] {
  if (!status) return NO_LANGUAGES;
  return status.note?.effective ?? status.active;
}

export function isLoadingEffective(status: ProofingStatus | undefined): boolean {
  if (!status) return false;
  const loading = new Set(
    status.languages.filter((language) => language.state === 'loading').map((language) => language.id),
  );
  return effectiveLanguages(status).some((id) => loading.has(id));
}

/** A replaced dictionary changes its revision. */
export function readyLanguageKey(status: ProofingStatus | undefined): string {
  if (!status) return '';
  const revisions = new Map(status.languages.map((language) => [language.id, language.revision]));
  return readyLanguages(status)
    .map((id) => `${id}@${revisions.get(id) ?? '0'}`)
    .join(',');
}

/**
 * The on/off toggle is not included because the editor reads it live.
 */
export function readyLanguages(status: ProofingStatus | undefined): readonly string[] {
  if (!status) return NO_LANGUAGES;
  const ready = new Set(
    status.languages.filter((language) => language.state === 'ready').map((language) => language.id),
  );
  return effectiveLanguages(status).filter((id) => ready.has(id));
}

/**
 * Kept apart from the status so the editor and the settings page each read only what they need.
 */
export function useProofingNoteIgnores(noteId: string | undefined) {
  return useQuery({
    queryKey: [...PROOFING_IGNORES_KEY, noteId ?? ''],
    queryFn: ({ signal }) => proofingClient.noteIgnores(noteId ?? '', signal),
    enabled: noteId !== undefined && noteId.length > 0,
  });
}

export function useInvalidateProofing(): () => void {
  const client = useQueryClient();
  return () => {
    void client.invalidateQueries({ queryKey: PROOFING_STATUS_KEY });
    void client.invalidateQueries({ queryKey: PROOFING_PERSONAL_KEY });
  };
}

/**
 * Set on the mutation so a second write started before the first ends does not drop them.
 */
export interface WriteCallbacks<TData, TVariables> {
  readonly onSuccess?: (data: TData, variables: TVariables) => void;
  readonly onError?: (error: unknown, variables: TVariables) => void;
  readonly onSettled?: (variables: TVariables) => void;
}

/**
 * A host reply holds the whole list so success sets the cache from it. Errors are silent since the caller reports them. The status is not touched.
 */
function usePersonalWordWrite<V>(
  run: (vars: V) => Promise<PersonalWords>,
  on: WriteCallbacks<PersonalWords, V> = {},
) {
  const client = useQueryClient();
  return useMutation({
    meta: { silentError: true },
    mutationFn: run,
    onSuccess: (words, vars) => {
      client.setQueryData(PROOFING_PERSONAL_KEY, words);
      on.onSuccess?.(words, vars);
    },
    onError: (error, vars) => {
      void client.invalidateQueries({ queryKey: PROOFING_PERSONAL_KEY });
      on.onError?.(error, vars);
    },
    onSettled: (_data, _error, vars) => on.onSettled?.(vars),
  });
}

/** The status is left alone since a word is not a language change. */
export function useInvalidateProofingWords(noteId?: string): () => void {
  const client = useQueryClient();
  return () => {
    void client.invalidateQueries({ queryKey: PROOFING_PERSONAL_KEY });
    if (noteId !== undefined && noteId.length > 0) {
      void client.invalidateQueries({ queryKey: [...PROOFING_IGNORES_KEY, noteId] });
    }
  };
}

export type AddPersonalWordVars = { word: string; language?: string | null };
export type RemovePersonalWordVars = { word: string; language: string | null };
export type RescopePersonalWordVars = { word: string; from: string | null; to: string | null };

export function useAddPersonalWord(on?: WriteCallbacks<PersonalWords, AddPersonalWordVars>) {
  return usePersonalWordWrite<AddPersonalWordVars>(
    ({ word, language }) => proofingClient.addPersonalWord(word, language),
    on,
  );
}

export function useRemovePersonalWord(on?: WriteCallbacks<PersonalWords, RemovePersonalWordVars>) {
  return usePersonalWordWrite<RemovePersonalWordVars>(
    ({ word, language }) => proofingClient.removePersonalWord(word, language),
    on,
  );
}

/**
 * The order matters since a failure between the two leaves the word in both scopes never in neither.
 */
export function useRescopePersonalWord(on?: WriteCallbacks<PersonalWords, RescopePersonalWordVars>) {
  return usePersonalWordWrite<RescopePersonalWordVars>(async ({ word, from, to }) => {
    await proofingClient.addPersonalWord(word, to);
    return proofingClient.removePersonalWord(word, from);
  }, on);
}

function useNoteIgnoreWrite(
  noteId: string,
  run: (word: string) => Promise<NoteIgnores>,
  on: WriteCallbacks<NoteIgnores, string> = {},
) {
  const client = useQueryClient();
  const key = [...PROOFING_IGNORES_KEY, noteId];
  return useMutation({
    meta: { silentError: true },
    mutationFn: run,
    onSuccess: (words, word) => {
      client.setQueryData(key, words);
      on.onSuccess?.(words, word);
    },
    onError: (error, word) => {
      void client.invalidateQueries({ queryKey: key });
      on.onError?.(error, word);
    },
    onSettled: (_data, _error, word) => on.onSettled?.(word),
  });
}

export function useAddNoteIgnore(noteId: string, on?: WriteCallbacks<NoteIgnores, string>) {
  return useNoteIgnoreWrite(noteId, (word) => proofingClient.addNoteIgnore(noteId, word), on);
}

export function useRemoveNoteIgnore(noteId: string, on?: WriteCallbacks<NoteIgnores, string>) {
  return useNoteIgnoreWrite(noteId, (word) => proofingClient.removeNoteIgnore(noteId, word), on);
}
