import type { TranslateFn } from "@/i18n/types"

interface TrashKind {
  icon: string
  labelKey: string
  pluralKey: string
}

// Lookups fall back rather than throw since the server decides which kinds exist.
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

export function kindLabel(kind: string, t: TranslateFn): string {
  const known = KINDS[kind]
  return known ? t("Trash", known.labelKey) : kind
}

export function kindPluralLabel(kind: string, t: TranslateFn): string {
  const known = KINDS[kind]
  return known ? t("Trash", known.pluralKey) : kind
}

// Each kind is matched exactly since a grouped option would hide deleted folders.
export const FILTER_KINDS = ["note", "mindmap", "deck", "card", "fact", "library-folder"] as const
