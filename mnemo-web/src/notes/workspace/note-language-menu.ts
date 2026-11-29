/** Functions read a choice rather than the status because a second tick can come before the first write returns. */

import type {
  NoteProofing,
  NoteProofingChoice,
  ProofingLanguage,
  ProofingStatus,
} from '../proofing/types';

const NO_IDS: readonly string[] = [];
const NO_LANGUAGES: readonly ProofingLanguage[] = [];

export interface NoteLanguageState {
  readonly choice: NoteProofingChoice;
  readonly active: readonly string[];
  readonly catalogue: readonly ProofingLanguage[];
}

export function storedChoice(note: NoteProofing | null | undefined): NoteProofingChoice {
  if (note?.mode === 'custom') return { mode: 'custom', languages: note.languages };
  return { mode: note?.mode ?? 'default' };
}

export function noteLanguageState(
  status: ProofingStatus | undefined,
  choice?: NoteProofingChoice | null,
): NoteLanguageState {
  return {
    choice: choice ?? storedChoice(status?.note),
    active: status?.active ?? NO_IDS,
    catalogue: status?.languages ?? NO_LANGUAGES,
  };
}

export function noteLanguageIds(state: NoteLanguageState): readonly string[] {
  const { choice } = state;
  if (choice.mode === 'off') return NO_IDS;
  if (choice.mode === 'custom') return choice.languages ?? NO_IDS;
  return state.active;
}

export function menuLanguages(state: NoteLanguageState): readonly ProofingLanguage[] {
  const ids = [...new Set([...state.active, ...noteLanguageIds(state)])];
  return ids.flatMap((id) => state.catalogue.find((entry) => entry.id === id) ?? []);
}

export function tickedLanguageIds(state: NoteLanguageState): readonly string[] {
  const listed = new Set(state.catalogue.map((language) => language.id));
  return noteLanguageIds(state).filter((id) => listed.has(id));
}

export function sameLanguages(a: readonly string[], b: readonly string[]): boolean {
  const left = new Set(a);
  const right = new Set(b);
  return left.size === right.size && [...left].every((id) => right.has(id));
}

export function noteLanguageChoice(state: NoteLanguageState, id: string): NoteProofingChoice {
  const base = noteLanguageIds(state);
  const next = base.includes(id) ? base.filter((entry) => entry !== id) : [...new Set([...base, id])];
  if (next.length === 0) return { mode: 'off' };
  if (sameLanguages(next, state.active)) return { mode: 'default' };
  return { mode: 'custom', languages: next };
}
