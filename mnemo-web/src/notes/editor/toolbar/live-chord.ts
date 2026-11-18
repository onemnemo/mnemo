/**
 * Matches a key press against an editor action's chord as the keybind store holds it right now.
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

export function liveChordMatches(event: KeyboardEvent, actionId: string, defaultChord: string): boolean {
  const { keybinds } = useKeybindStore.getState();
  if (!keybinds.some((k) => k.namespace === NAMESPACE && k.actionId === actionId)) {
    let parsed = defaults.get(defaultChord);
    if (!parsed) {
      parsed = parseChord(defaultChord);
      defaults.set(defaultChord, parsed);
    }
    return matchesEvent(parsed, event);
  }
  if (matcherFor !== keybinds || !matcher) {
    matcher = localMatcher(keybinds, NAMESPACE);
    matcherFor = keybinds;
  }
  return matcher(event)?.actionId === actionId;
}
