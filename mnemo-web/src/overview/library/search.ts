// Matches the desktop's IgnoreCase and IgnoreNonSpace comparison.
export function fold(text: string): string {
  return text
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
}

export function searchBlob(parts: { title: string; description: string; gallery: string; author: string }): string {
  return fold(`${parts.title} ${parts.description} ${parts.gallery} ${parts.author}`)
}

export function matches(blob: string, query: string): boolean {
  const needle = fold(query.trim())
  return needle === "" || blob.includes(needle)
}
