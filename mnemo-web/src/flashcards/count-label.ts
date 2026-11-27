const MARK = "\u0001"

/**
 * A "{0} new" style string split around its number, so the number can be set in its own weight.
 * The count goes through the translation as a marker, so a language that puts it last still works.
 * When the string has no spot for the marker, `after` is null and the text is the whole sentence.
 */
export function aroundCount(translate: (marker: string) => string): readonly [before: string, after: string | null] {
  const text = translate(MARK)
  const at = text.indexOf(MARK)
  return at < 0 ? [text, null] : [text.slice(0, at), text.slice(at + MARK.length)]
}
