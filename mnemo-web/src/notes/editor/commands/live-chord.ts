/**
 * Matches a key press against editor actions' chords as the keybind store holds them right now.
 *
 * The note editor binds most chords statically from the command catalog. An action matched here
 * follows a rebind at once, and falls back to the manifest default while the store has no row for
 * it, which is how it behaves before the catalog loads or against a Host that does not serve it.
 */

import { matchesEvent, parseChord, type ParsedChord } from '@/keybinds/chord';
import { localMatcher, type LocalActionMatcher } from '@/keybinds/local';
import { useKeybindStore } from '@/keybinds/store';
import type { Keybind } from '@/keybinds/types';

const NAMESPACE = 'editor';

let matcherFor: readonly Keybind[] | null = null;
let matcher: LocalActionMatcher | null = null;
const defaults = new Map<string, ParsedChord>();

function parsedDefault(chord: string): ParsedChord {
  let parsed = defaults.get(chord);
  if (!parsed) {
    parsed = parseChord(chord);
    defaults.set(chord, parsed);
  }
  return parsed;
}

function liveMatcher(keybinds: readonly Keybind[]): LocalActionMatcher {
  if (matcherFor !== keybinds || !matcher) {
    matcher = localMatcher(keybinds, NAMESPACE);
    matcherFor = keybinds;
  }
  return matcher;
}

/** Which of `actionDefaults` a press is, or null. An action the catalog has no row for answers to its default chord. */
export function liveChordAction<A extends string>(
  event: KeyboardEvent,
  actionDefaults: Readonly<Record<A, string>>,
): A | null {
  const { keybinds, byAction } = useKeybindStore.getState();
  const hit = liveMatcher(keybinds)(event);
  if (hit) return hit.actionId in actionDefaults ? (hit.actionId as A) : null;
  for (const action of Object.keys(actionDefaults) as A[]) {
    if (action in byAction) continue;
    if (matchesEvent(parsedDefault(actionDefaults[action]), event)) return action;
  }
  return null;
}

export function liveChordMatches(event: KeyboardEvent, actionId: string, defaultChord: string): boolean {
  return liveChordAction(event, { [actionId]: defaultChord }) === actionId;
}
