export interface Segment {
  text: string
  hit: boolean
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
}

export function segmentsOf(text: string, tokens: readonly string[]): Segment[] {
  const words = tokens.filter(Boolean)
  if (words.length === 0 || text === "") return [{ text, hit: false }]
  const pattern = new RegExp(`(${[...words].sort((a, b) => b.length - a.length).map(escapeRegex).join("|")})`, "gi")
  return text
    .split(pattern)
    .map((part, i) => ({ text: part, hit: i % 2 === 1 }))
    .filter((segment) => segment.text !== "")
}

/** Splits text at UTF-16 positions, the same unit fuzzy reports, so an emoji does not shift the marks. */
export function segmentsAt(text: string, idx: readonly number[]): Segment[] {
  if (idx.length === 0) return [{ text, hit: false }]
  const at = new Set(idx)
  const out: Segment[] = []
  for (let i = 0; i < text.length; i++) {
    const hit = at.has(i)
    const last = out[out.length - 1]
    if (last && last.hit === hit) last.text += text[i]
    else out.push({ text: text[i], hit })
  }
  return out
}
