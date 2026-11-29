/** Display only since update comparisons use the whole version string. */
export function formatVersion(version: string | undefined): string {
  if (!version) return "…"
  const plus = version.indexOf("+")
  return plus === -1 ? version : version.slice(0, plus)
}
