import { flattenMath, splitMath } from "./math"

// Not CommonMark. It reads __x__ as strong and has no ==x== form.

export type CardMark = "bold" | "italic" | "underline" | "code" | "highlight"

export type CardInline =
  | { kind: "text"; value: string }
  | { kind: "math"; value: string; display: boolean }
  | { kind: "ruby"; base: string; reading: string }
  | { kind: "mark"; mark: CardMark; children: CardInline[] }

export type CardBlock =
  | { kind: "text"; content: CardInline[] }
  | { kind: "list"; items: CardInline[][] }

/** Longest first so `**` is not read as two italics. */
const MARKERS: [string, CardMark][] = [
  ["**", "bold"],
  ["__", "underline"],
  ["==", "highlight"],
  ["*", "italic"],
  ["`", "code"],
]

// The optional carriage return keeps imported line endings out of the item.
const BULLET = /^[ \t]*- (.*?)\r?$/

const WHITESPACE = /\s/

const WORD = /[\p{L}\p{N}]/u

// A formula counts as one character. `**$E=mc^2$**` is bold.
type Unit = { char: string; math?: { value: string; display: boolean } }

const MATH_UNIT = "\uE000"

type DelimiterToken = {
  t: "delim"
  marker: string
  mark: CardMark
  opens: boolean
  closes: boolean
}

type Token =
  | { t: "text"; value: string }
  | { t: "math"; value: string; display: boolean }
  | { t: "ruby"; base: string; reading: string }
  | DelimiterToken

function unitsOf(source: string): Unit[] {
  const units: Unit[] = []
  for (const piece of splitMath(source)) {
    if (piece.kind === "math") {
      units.push({ char: MATH_UNIT, math: { value: piece.value, display: piece.display } })
      continue
    }
    for (const char of piece.value) units.push({ char })
  }
  return units
}

function markerAt(units: Unit[], at: number): [string, CardMark] | null {
  for (const [marker, mark] of MARKERS) {
    let matched = true
    for (let i = 0; i < marker.length; i += 1) {
      const unit = units[at + i]
      if (!unit || unit.math || unit.char !== marker[i]) {
        matched = false
        break
      }
    }
    if (matched) return [marker, mark]
  }
  return null
}

// Keep in step with BaseRanges in AnkiFurigana.cs.
const RUBY_BASE =
  /^[\u2E80-\u2FDF\u3005-\u3007\u3021-\u3029\u3038-\u303B\u3041-\u3096\u309D-\u309F\u30A1-\u30FA\u30FC-\u30FF\u31F0-\u31FF\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF\uFF66-\uFF9D\u{20000}-\u{2FA1F}\u{30000}-\u{3134F}]+$/u
const RUBY_READING = /^[\p{L}\p{M} '\-ー・]+$/u

// Must match AnkiFurigana.IsRuby. The ruby-pairs.json fixture checks it.
function rubyAt(units: Unit[], at: number): { base: string; reading: string; length: number } | null {
  if (units[at]?.char !== "[" || units[at].math || units[at - 1]?.char === "!") return null
  const read = (from: number, stop: string, banned: string): { text: string; end: number } | null => {
    let text = ""
    for (let i = from; i < units.length; i += 1) {
      const unit = units[i]
      if (unit.math || unit.char === "\n" || banned.includes(unit.char)) return null
      if (unit.char === stop) return { text, end: i }
      text += unit.char
    }
    return null
  }
  const base = read(at + 1, "]", "[")
  if (!base || !RUBY_BASE.test(base.text) || units[base.end + 1]?.char !== "(") return null
  const reading = read(base.end + 2, ")", "(")
  if (!reading || !RUBY_READING.test(reading.text.trim())) return null
  return { base: base.text, reading: reading.text.trim(), length: reading.end + 1 - at }
}

function pushText(tokens: Token[], value: string): void {
  const last = tokens[tokens.length - 1]
  if (last?.t === "text") last.value += value
  else tokens.push({ t: "text", value })
}

function delimiter(
  marker: string,
  mark: CardMark,
  before: Unit | undefined,
  after: Unit | undefined,
): DelimiterToken {
  return {
    t: "delim",
    marker,
    mark,
    opens:
      after !== undefined &&
      !WHITESPACE.test(after.char) &&
      !(before !== undefined && WORD.test(before.char)),
    closes:
      before !== undefined &&
      !WHITESPACE.test(before.char) &&
      !(after !== undefined && WORD.test(after.char)),
  }
}

// Spaces inside a delimiter stop it opening or closing. 5 * 3 * 2 stays as typed.
function tokenize(units: Unit[]): Token[] {
  const tokens: Token[] = []
  let at = 0
  while (at < units.length) {
    if (
      units[at]?.char === "*" &&
      units[at + 1]?.char === "*" &&
      units[at + 2]?.char === "*" &&
      units[at + 3]?.char !== "*"
    ) {
      const before = units[at - 1]
      const after = units[at + 3]
      const run = delimiter("***", "bold", before, after)
      // The toolbar nests bold and italic either way. A closing run reverses the order.
      const order: [string, CardMark][] = run.closes && !run.opens
        ? [["*", "italic"], ["**", "bold"]]
        : [["**", "bold"], ["*", "italic"]]
      for (const [marker, mark] of order)
        tokens.push({ ...run, marker, mark })
      at += 3
      continue
    }

    const ruby = rubyAt(units, at)
    if (ruby) {
      tokens.push({ t: "ruby", base: ruby.base, reading: ruby.reading })
      at += ruby.length
      continue
    }

    const found = markerAt(units, at)
    if (found) {
      const [marker, mark] = found
      const before = units[at - 1]
      const after = units[at + marker.length]
      // A marker touching a word on its outside stays as typed. 2*3*4 is left alone.
      tokens.push(delimiter(marker, mark, before, after))
      at += marker.length
      continue
    }
    const unit = units[at]
    if (unit.math) tokens.push({ t: "math", value: unit.math.value, display: unit.math.display })
    else pushText(tokens, unit.char)
    at += 1
  }
  return tokens
}

function findClose(tokens: Token[], from: number, marker: string): number {
  let nested = 0
  for (let i = from; i < tokens.length; i += 1) {
    const token = tokens[i]
    if (token.t !== "delim" || token.marker !== marker) continue
    if (token.opens) {
      nested += 1
      continue
    }
    if (!token.closes) continue
    if (nested === 0) return i
    nested -= 1
  }
  return -1
}

function sourceOf(tokens: Token[]): string {
  return tokens
    .map((token) => {
      if (token.t === "text") return token.value
      if (token.t === "delim") return token.marker
      if (token.t === "ruby") return `[${token.base}](${token.reading})`
      return token.display ? `$$${token.value}$$` : `$${token.value}$`
    })
    .join("")
}

function appendText(nodes: CardInline[], value: string): void {
  const last = nodes[nodes.length - 1]
  if (last?.kind === "text") last.value += value
  else nodes.push({ kind: "text", value })
}

function pairMarks(tokens: Token[]): CardInline[] {
  const nodes: CardInline[] = []
  let at = 0
  while (at < tokens.length) {
    const token = tokens[at]
    if (token.t === "text") {
      appendText(nodes, token.value)
      at += 1
      continue
    }
    if (token.t === "math") {
      nodes.push({ kind: "math", value: token.value, display: token.display })
      at += 1
      continue
    }
    if (token.t === "ruby") {
      nodes.push({ kind: "ruby", base: token.base, reading: token.reading })
      at += 1
      continue
    }

    const close = token.opens ? findClose(tokens, at + 1, token.marker) : -1
    if (close > at + 1) {
      const inner = tokens.slice(at + 1, close)
      nodes.push({
        kind: "mark",
        mark: token.mark,
        children: token.mark === "code" ? [{ kind: "text", value: sourceOf(inner) }] : pairMarks(inner),
      })
      at = close + 1
      continue
    }
    appendText(nodes, token.marker)
    at += 1
  }
  return nodes
}

function parseInline(source: string): CardInline[] {
  return pairMarks(tokenize(unitsOf(source)))
}

// Plain text stays one string because the screens use pre-wrap.
export function parseCardText(source: string): CardBlock[] {
  const text = source ?? ""
  const lines = text.split("\n")
  const items = lines.map((line) => BULLET.exec(line)?.[1] ?? null)
  if (items.every((item) => item === null)) return [{ kind: "text", content: parseInline(text) }]

  const blocks: CardBlock[] = []
  let run: string[] = []

  const flush = () => {
    const joined = run.join("\n")
    run = []
    if (joined.trim()) blocks.push({ kind: "text", content: parseInline(joined) })
  }

  for (let i = 0; i < lines.length; i += 1) {
    const item = items[i]
    if (item === null) {
      run.push(lines[i])
      continue
    }
    flush()
    const last = blocks[blocks.length - 1]
    if (last?.kind === "list") last.items.push(parseInline(item))
    else blocks.push({ kind: "list", items: [parseInline(item)] })
  }
  flush()

  return blocks
}

function plainInline(nodes: CardInline[]): string {
  return nodes
    .map((node) => {
      if (node.kind === "text") return node.value
      if (node.kind === "math") return flattenMath(node.value)
      if (node.kind === "ruby") return `${node.base}(${node.reading})`
      return plainInline(node.children)
    })
    .join("")
}

export function plainCardText(source: string): string {
  return parseCardText(source)
    .map((block) =>
      block.kind === "list" ? block.items.map(plainInline).join("\n") : plainInline(block.content),
    )
    .join("\n")
}
