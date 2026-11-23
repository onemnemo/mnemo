const MARK = "\u0001"

/**
 * A "{0} new" style string split around its number, so the number can be set in its own weight.
 * The count goes through the translation as a marker, so a language that puts it last still works.
 */
export function aroundCount(translate: (marker: string) => string): readonly [before: string, after: string] {
  const [before = "", after = ""] = translate(MARK).split(MARK)
  return [before, after]
}
