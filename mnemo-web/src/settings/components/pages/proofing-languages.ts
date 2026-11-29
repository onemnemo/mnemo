import { labelOf, type LanguageNamer } from "@/notes/proofing/language-names"
import type { ProofingLanguage } from "@/notes/proofing/types"

/** The select value for a word on no single language. A Radix item cannot be empty and a star is not a legal tag. */
export const ANY_LANGUAGE = "*"

/** A bare code such as en resolves to the listed dictionary sharing its primary subtag. */
export function resolveScope(stored: string | null, languages: readonly ProofingLanguage[]): string {
  if (stored === null) return ANY_LANGUAGE
  return languageForScope(stored, languages)?.id ?? stored
}

function languageForScope(scope: string, languages: readonly ProofingLanguage[]): ProofingLanguage | undefined {
  // Match the exact id first so an en-US word never moves to a sibling dictionary.
  const exact = languages.find((language) => language.id === scope)
  if (exact) return exact
  const primary = primarySubtag(scope)
  return languages.find((language) => primarySubtag(language.id) === primary)
}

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

/** Add before remove so a failure between the two calls never loses the word. */
export interface ScopeChange {
  /** The stored string. Removal matches it exactly. */
  readonly from: string | null
  readonly to: string | null
}

/** Picking the shown option is a no-op. A rewrite would let the removal delete the row just added. */
export function scopeChange(
  stored: string | null,
  chosen: string,
  languages: readonly ProofingLanguage[],
): ScopeChange | null {
  if (chosen === resolveScope(stored, languages)) return null
  return { from: stored, to: chosen === ANY_LANGUAGE ? null : chosen }
}

/** Scopes from the older setting were never canonicalised. The lookup ignores case. */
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
