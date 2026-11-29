const MARK = "\u0001"

export function aroundCount(translate: (marker: string) => string): readonly [before: string, after: string | null] {
  const text = translate(MARK)
  const at = text.indexOf(MARK)
  return at < 0 ? [text, null] : [text.slice(0, at), text.slice(at + MARK.length)]
}
