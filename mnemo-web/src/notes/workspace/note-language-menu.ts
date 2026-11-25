/**
 * What the note's Spelling submenu says and what each row writes.
 *
 * Apart from the menu because the interesting part is the arithmetic: which
 * rows are ticked, and what a tick turns into on the wire.
 *
 * Everything reads a choice rather than the status. The menu is allowed to run
 * ahead of what the host has stored, since a second tick lands long before the
 * first write has come back, and composing that tick against the status would
 * compose it against a choice already superseded.
 */

import type {
  NoteProofing,
  NoteProofingChoice,
  ProofingLanguage,
  ProofingStatus,
} from '../proofing/types';

const NO_IDS: readonly string[] = [];
const NO_LANGUAGES: readonly ProofingLanguage[] = [];

export interface NoteLanguageState {
  /** What the note is set to, which may be ahead of what the host has stored. */
  readonly choice: NoteProofingChoice;
  /** The global set a note on the defaults follows. */
  readonly active: readonly string[];
  /** Every listed language. */
  readonly catalogue: readonly ProofingLanguage[];
}

/** The choice a stored answer amounts to. A note with no entry follows the defaults. */
export function storedChoice(note: NoteProofing | null | undefined): NoteProofingChoice {
  if (note?.mode === 'custom') return { mode: 'custom', languages: note.languages };
  return { mode: note?.mode ?? 'default' };
}

/** What the menu draws, optionally from a choice it is holding ahead of the status. */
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

/** The ids ticked for this note: its own list when it has one, the global set on the defaults. */
export function noteLanguageIds(state: NoteLanguageState): readonly string[] {
  const { choice } = state;
  if (choice.mode === 'off') return NO_IDS;
  if (choice.mode === 'custom') return choice.languages ?? NO_IDS;
  return state.active;
}

/**
 * The languages the submenu lists: the defaults, then any language the note
 * already uses that the defaults do not name. Ids the catalogue no longer lists
 * are left out.
 */
export function menuLanguages(state: NoteLanguageState): readonly ProofingLanguage[] {
  const ids = [...new Set([...state.active, ...noteLanguageIds(state)])];
  return ids.flatMap((id) => state.catalogue.find((entry) => entry.id === id) ?? []);
}

/** The ticked languages that the catalogue lists. */
export function tickedLanguageIds(state: NoteLanguageState): readonly string[] {
  const listed = new Set(state.catalogue.map((language) => language.id));
  return noteLanguageIds(state).filter((id) => listed.has(id));
}

/** True when both lists name the same languages, whatever their order. */
export function sameLanguages(a: readonly string[], b: readonly string[]): boolean {
  const left = new Set(a);
  const right = new Set(b);
  return left.size === right.size && [...left].every((id) => right.has(id));
}

/**
 * What ticking or unticking one language writes.
 *
 * A note still on the defaults takes a copy of the global set before the tick
 * lands, so switching a second language on pins the first rather than silently
 * narrowing the note to one. A tick on a note that is off turns it back on with
 * that language alone. Unticking the last language writes `off`, and a list that
 * names the same languages as the defaults writes `default`, so that note keeps
 * following them.
 */
export function noteLanguageChoice(state: NoteLanguageState, id: string): NoteProofingChoice {
  const base = noteLanguageIds(state);
  const next = base.includes(id) ? base.filter((entry) => entry !== id) : [...new Set([...base, id])];
  if (next.length === 0) return { mode: 'off' };
  if (sameLanguages(next, state.active)) return { mode: 'default' };
  return { mode: 'custom', languages: next };
}
