// The ids are what persists and what data-accent holds.
export const ACCENTS = [
  { id: "terracotta", label: "AccentTerracotta" },
  { id: "amber", label: "AccentAmber" },
  { id: "rose", label: "AccentRose" },
  { id: "plum", label: "AccentPlum" },
  { id: "iris", label: "AccentIris" },
  { id: "indigo", label: "AccentIndigo" },
  { id: "blue", label: "AccentBlue" },
  { id: "teal", label: "AccentTeal" },
  { id: "sage", label: "AccentSage" },
  { id: "graphite", label: "AccentGraphite" },
] as const

export type AccentId = (typeof ACCENTS)[number]["id"]

export const DEFAULT_ACCENT: AccentId = "blue"

export function resolveAccent(value: unknown): AccentId {
  return ACCENTS.find((accent) => accent.id === value)?.id ?? DEFAULT_ACCENT
}
