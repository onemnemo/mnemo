import type { TranslateFn } from "@/i18n/types"

/** How one kind of deleted thing is drawn and named. */
interface TrashKind {
  icon: string
  /** Key in the Trash namespace. */
  labelKey: string
  /** Key for the plural name, which labels the filter chip. */
  pluralKey: string
}

/**
 * The kinds this build knows how to draw.
 *
 * The server is the authority on what kinds exist: a module ships its own source and can be
 * absent, so the trash can hold a row this app has no entry for. That is why lookups fall back
 * rather than throwing, and why the entry's own `sourceAvailable` decides what can be done with
 * a row, not this table.
 *
 * Folders are one shared tree, so one kind covers every folder whatever it held.
 */
const KINDS: Record<string, TrashKind> = {
  note: { icon: "common/file-text", labelKey: "KindNote", pluralKey: "KindPluralNote" },
  mindmap: { icon: "sidebar/mindmap", labelKey: "KindMindmap", pluralKey: "KindPluralMindmap" },
  deck: { icon: "sidebar/flashcard", labelKey: "KindDeck", pluralKey: "KindPluralDeck" },
  card: { icon: "square-stack", labelKey: "KindCard", pluralKey: "KindPluralCard" },
  fact: { icon: "layers", labelKey: "KindFact", pluralKey: "KindPluralFact" },
  "library-folder": { icon: "common/folder", labelKey: "KindLibraryFolder", pluralKey: "KindPluralLibraryFolder" },
}

export function kindIcon(kind: string): string {
  return KINDS[kind]?.icon ?? "common/trash"
}

/** The kind written for a person, or the raw kind when this build has no name for it. */
export function kindLabel(kind: string, t: TranslateFn): string {
  const known = KINDS[kind]
  return known ? t("Trash", known.labelKey) : kind
}

/** The plural kind name for a filter chip, or the raw kind when this build has no name for it. */
export function kindPluralLabel(kind: string, t: TranslateFn): string {
  const known = KINDS[kind]
  return known ? t("Trash", known.pluralKey) : kind
}

/**
 * The kinds offered as filters, module by module.
 *
 * Each one is a kind the server matches exactly, so there is no grouped "Notes" option: it would
 * quietly hide deleted folders from somebody who picked it to find them.
 */
export const FILTER_KINDS = ["note", "mindmap", "deck", "card", "fact", "library-folder"] as const
