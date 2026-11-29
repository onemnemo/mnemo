import { labelOf, type LanguageNamer } from "@/notes/proofing/language-names"
import type { ProofingLanguage } from "@/notes/proofing/types"

export interface LanguageRowModel {
  readonly language: ProofingLanguage
  readonly label: string
  readonly ticked: boolean
}

export function foldForSearch(text: string): string {
  return text.normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase()
}

/** Pinned ids come first and the order is fixed at open so a ticked row does not move. */
export function languageRows(
  languages: readonly ProofingLanguage[],
  pinned: readonly string[],
  list: readonly string[],
  namer: LanguageNamer,
): LanguageRowModel[] {
  const rows = languages.map((language) => ({
    language,
    label: labelOf(language, languages, namer),
    ticked: list.includes(language.id),
  }))
  const rank = (id: string) => {
    const at = pinned.indexOf(id)
    return at < 0 ? pinned.length : at
  }
  return rows.sort((a, b) => rank(a.language.id) - rank(b.language.id) || a.label.localeCompare(b.label))
}

export function filterRows(rows: readonly LanguageRowModel[], query: string): LanguageRowModel[] {
  const needle = foldForSearch(query.trim())
  if (needle.length === 0) return [...rows]
  return rows.filter((row) => foldForSearch(row.label).includes(needle))
}

export function toggled(list: readonly string[], id: string): readonly string[] {
  return list.includes(id) ? list.filter((entry) => entry !== id) : [...list, id]
}

export type DictionaryPick = { aff: File; dic: File } | null

export function dictionaryPair(files: readonly File[]): DictionaryPick {
  const named = (extension: string) => files.filter((file) => file.name.toLowerCase().endsWith(extension))
  const aff = named(".aff")
  const dic = named(".dic")
  if (files.length !== 2 || aff.length !== 1 || dic.length !== 1) return null
  return { aff: aff[0], dic: dic[0] }
}
