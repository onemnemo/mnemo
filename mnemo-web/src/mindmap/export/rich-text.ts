import type { InlineSpan, TextStyle } from "@/notes/model/types"

export interface Fragment {
  readonly text: string
  readonly bold: boolean
  readonly italic: boolean
  readonly underline: boolean
  readonly strike: boolean
  readonly code: boolean
  readonly subscript: boolean
  readonly superscript: boolean
  readonly swatch: string | null
  readonly link: boolean
}

interface StyledChar {
  readonly char: string
  readonly style: Omit<Fragment, "text">
}

export function sliceRuns(runs: readonly InlineSpan[], lines: readonly string[]): Fragment[][] {
  const source = charsOf(runs)
  let at = 0

  return lines.map((line) => {
    const chars: StyledChar[] = []
    for (const char of line) {
      if (isSpace(char)) {
        const style = at < source.length ? source[at].style : PLAIN
        while (at < source.length && isSpace(source[at].char)) {
          at += 1
        }
        chars.push({ char, style })
        continue
      }
      while (at < source.length && isSpace(source[at].char)) {
        at += 1
      }
      const next = at < source.length ? source[at] : null
      if (next && next.char === char) {
        at += 1
        chars.push(next)
      } else {
        chars.push({ char, style: PLAIN })
      }
    }
    return fold(chars)
  })
}

const PLAIN: Omit<Fragment, "text"> = {
  bold: false,
  italic: false,
  underline: false,
  strike: false,
  code: false,
  subscript: false,
  superscript: false,
  swatch: null,
  link: false,
}

function charsOf(runs: readonly InlineSpan[]): StyledChar[] {
  const out: StyledChar[] = []
  for (const run of runs) {
    const style = styleOf(run.style, run.kind !== "text")
    const text =
      run.kind === "text"
        ? run.text
        : run.kind === "equation"
          ? run.latex
          : `${String(run.numerator)}/${String(run.denominator)}`
    for (const char of text) {
      out.push({ char, style })
    }
  }
  return out
}

function styleOf(style: TextStyle, atom: boolean): Omit<Fragment, "text"> {
  return {
    bold: style.bold,
    italic: style.italic || atom,
    underline: style.underline,
    strike: style.strikethrough,
    code: style.code,
    subscript: style.subscript,
    superscript: style.superscript,
    swatch: style.foregroundColor || null,
    link: style.linkUrl !== null && style.linkUrl !== "",
  }
}

function fold(chars: readonly StyledChar[]): Fragment[] {
  const out: Fragment[] = []
  for (const { char, style } of chars) {
    const last = out[out.length - 1]
    if (last && sameStyle(last, style)) {
      out[out.length - 1] = { ...last, text: last.text + char }
    } else {
      out.push({ ...style, text: char })
    }
  }
  return out
}

function sameStyle(a: Omit<Fragment, "text">, b: Omit<Fragment, "text">): boolean {
  return (
    a.bold === b.bold &&
    a.italic === b.italic &&
    a.underline === b.underline &&
    a.strike === b.strike &&
    a.code === b.code &&
    a.subscript === b.subscript &&
    a.superscript === b.superscript &&
    a.swatch === b.swatch &&
    a.link === b.link
  )
}

function isSpace(char: string): boolean {
  return /\s/.test(char)
}
