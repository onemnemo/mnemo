// Offsets are UTF-16 code units local to the segment. A check answers 503 while a dictionary loads so callers skip those segments.

import { apiFetch, apiSend } from '@/api/client';
import type {
  NoteIgnores,
  NoteProofing,
  NoteProofingChoice,
  PersonalWords,
  ProofingCheckRequest,
  ProofingCheckResponse,
  ProofingLanguage,
  ProofingStatus,
  ProofingSuggestRequest,
  ProofingSuggestResponse,
} from './types';

export interface ProofingClient {
  status(noteId?: string | null, signal?: AbortSignal): Promise<ProofingStatus>;
  check(request: ProofingCheckRequest, signal?: AbortSignal): Promise<ProofingCheckResponse>;
  suggest(request: ProofingSuggestRequest, signal?: AbortSignal): Promise<ProofingSuggestResponse>;
  personal(signal?: AbortSignal): Promise<PersonalWords>;
  // Both answer with the whole list so a caller can update its cache.
  addPersonalWord(word: string, language?: string | null): Promise<PersonalWords>;
  removePersonalWord(word: string, language?: string | null): Promise<PersonalWords>;
  noteIgnores(noteId: string, signal?: AbortSignal): Promise<NoteIgnores>;
  addNoteIgnore(noteId: string, word: string): Promise<NoteIgnores>;
  removeNoteIgnore(noteId: string, word: string): Promise<NoteIgnores>;
  noteLanguages(noteId: string, signal?: AbortSignal): Promise<NoteProofing>;
  setNoteLanguages(noteId: string, choice: NoteProofingChoice): Promise<NoteProofing>;
  importDictionary(files: DictionaryFiles): Promise<ProofingLanguage>;
  removeDictionary(id: string): Promise<void>;
  // Windows only.
  openLanguageSettings(): Promise<void>;
}

export interface DictionaryFiles {
  readonly aff: File;
  readonly dic: File;
}

// The default uses the bearer token fetch the rest of the app uses.
export interface ProofingTransport {
  json<T>(path: string, init?: RequestInit): Promise<T>;
  send(path: string, init?: RequestInit): Promise<void>;
}

export const defaultProofingTransport: ProofingTransport = {
  json: apiFetch,
  send: apiSend,
};

// A structural check so an injected transport can report 503 without the app error class.
export function isDictionaryLoading(error: unknown): boolean {
  return typeof error === 'object' && error !== null && (error as { status?: number }).status === 503;
}

function sendJson<T>(
  transport: ProofingTransport,
  method: 'POST' | 'PUT',
  path: string,
  body: unknown,
  signal?: AbortSignal,
): Promise<T> {
  return transport.json<T>(path, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal,
  });
}

function noteLanguagesPath(noteId: string): string {
  return `/proofing/notes/${encodeURIComponent(noteId)}/languages`;
}

function noteIgnoresPath(noteId: string): string {
  return `/proofing/notes/${encodeURIComponent(noteId)}/ignores`;
}

export function createProofingClient(
  transport: ProofingTransport = defaultProofingTransport,
): ProofingClient {
  return {
    status: (noteId, signal) =>
      transport.json<ProofingStatus>(
        noteId ? `/proofing/status?noteId=${encodeURIComponent(noteId)}` : '/proofing/status',
        { signal },
      ),
    check: (request, signal) =>
      sendJson<ProofingCheckResponse>(transport, 'POST', '/proofing/check', request, signal),
    suggest: (request, signal) =>
      sendJson<ProofingSuggestResponse>(transport, 'POST', '/proofing/suggest', request, signal),
    personal: (signal) => transport.json<PersonalWords>('/proofing/personal', { signal }),
    addPersonalWord: (word, language) =>
      sendJson<PersonalWords>(transport, 'POST', '/proofing/personal', { word, language }),
    removePersonalWord: (word, language) =>
      sendJson<PersonalWords>(transport, 'POST', '/proofing/personal/remove', { word, language }),
    noteIgnores: (noteId, signal) =>
      transport.json<NoteIgnores>(noteIgnoresPath(noteId), { signal }),
    addNoteIgnore: (noteId, word) =>
      sendJson<NoteIgnores>(transport, 'POST', noteIgnoresPath(noteId), { word }),
    removeNoteIgnore: (noteId, word) =>
      sendJson<NoteIgnores>(transport, 'POST', `${noteIgnoresPath(noteId)}/remove`, { word }),
    noteLanguages: (noteId, signal) =>
      transport.json<NoteProofing>(noteLanguagesPath(noteId), { signal }),
    setNoteLanguages: (noteId, choice) =>
      sendJson<NoteProofing>(transport, 'PUT', noteLanguagesPath(noteId), choice),
    importDictionary: ({ aff, dic }) => {
      const body = new FormData();
      body.append('aff', aff, aff.name);
      body.append('dic', dic, dic.name);
      return transport.json<ProofingLanguage>('/proofing/dictionaries', { method: 'POST', body });
    },
    removeDictionary: (id) =>
      transport.send(`/proofing/dictionaries/${encodeURIComponent(id)}`, { method: 'DELETE' }),
    openLanguageSettings: () => transport.send('/app/open-language-settings', { method: 'POST' }),
  };
}
