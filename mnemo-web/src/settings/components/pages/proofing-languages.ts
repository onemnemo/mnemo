import { labelOf, type LanguageNamer } from "@/notes/proofing/language-names"
import type { ProofingLanguage } from "@/notes/proofing/types"

/**
 * The scope select's value for a word that belongs to no single language.
 *
 * A Radix item cannot carry an empty value, and a star is not legal in a
 * language tag, so this can never collide with a scope a word already stores.
 */
export const ANY_LANGUAGE = "*"

/**
 * Which of the offered scopes a word is sitting on.
 *
 * A word seeded from the older editor setting carries a bare code such as `en`
 * rather than a catalogue id, and the host decides whether a scoped word applies
 * to a language by comparing primary subtags, so on a machine with `en-US`
 * listed a word scoped to `en` is scoped to that dictionary. Naming it any
 * other way would put two options reading "English" in one list.
 *
 * Only a scope no listed language answers for stays as it is stored, and it
 * is then an option of its own so the word's value is still one of them.
 */
export function resolveScope(stored: string | null, languages: readonly ProofingLanguage[]): string {
  if (stored === null) return ANY_LANGUAGE
  return languageForScope(stored, languages)?.id ?? stored
}

/** The listed language a scope names: its own id first, then one sharing its primary subtag. */
function languageForScope(scope: string, languages: readonly ProofingLanguage[]): ProofingLanguage | undefined {
  // The scope's own id wins over a relative of it, or a machine carrying both
  // en-GB and en-US would move an en-US word onto whichever came first.
  const exact = languages.find((language) => language.id === scope)
  if (exact) return exact
  const primary = primarySubtag(scope)
  return languages.find((language) => primarySubtag(language.id) === primary)
}

/**
 * The scopes one word's select may offer: no language, every
 * listed language, and nothing else unless the word is stored under a scope none of
 * them answers for.
 */
export function scopeValues(
  stored: string | null,
  languages: readonly ProofingLanguage[],
): readonly string[] {
  const values = [ANY_LANGUAGE]
  for (const language of languages) {
    if (!values.includes(language.id)) values.push(language.id)
  }
  const current = resolveScope(stored, languages)
  if (!values.includes(current)) values.push(current)
  return values
}

/**
 * An add and the removal that follows it, or nothing when the choice is the one
 * already shown.
 *
 * The order is the point. The host has no way to move a word, so a scope change
 * is two calls and a failure can land between them. Adding first leaves the word
 * under both scopes until the next change; removing first loses it outright.
 */
export interface ScopeChange {
  /** The string the word is stored under. A removal matches it exactly, so it goes back as it stands. */
  readonly from: string | null
  readonly to: string | null
}

/**
 * What picking a scope has to do.
 *
 * Nothing when the pick is the option the row already shows: a word stored as
 * `en` is shown on `en-US`, and rewriting it to that would move the stored
 * string without changing anything the user can see. That is also what keeps the
 * two scopes distinct, so the removal cannot take the row the add just made.
 */
export function scopeChange(
  stored: string | null,
  chosen: string,
  languages: readonly ProofingLanguage[],
): ScopeChange | null {
  if (chosen === resolveScope(stored, languages)) return null
  return { from: stored, to: chosen === ANY_LANGUAGE ? null : chosen }
}

/**
 * A stored scope's name. A code with no catalogue entry of its own is named by
 * its primary subtag, which is also how the host decides whether a scoped word
 * applies to a language. That comparison ignores case, because a scope carried
 * over from the older setting was never canonicalised.
 */
export function scopeLabel(
  scope: string,
  languages: readonly ProofingLanguage[],
  tr: LanguageNamer,
): string {
  const language = languageForScope(scope, languages)
  return language ? labelOf(language, languages, tr) : scope
}

function primarySubtag(id: string): string {
  const cut = id.indexOf("-")
  return (cut < 0 ? id : id.slice(0, cut)).toLowerCase()
}
