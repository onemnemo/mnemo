import { readFileSync } from "node:fs"

import { describe, expect, it } from "vitest"

import { parseCardText, plainCardText, type CardInline } from "./card-format"

/** The blocks flattened to a readable shape, so an expectation reads like the card does. */
function shape(source: string): unknown {
  return parseCardText(source).map((block) =>
    block.kind === "list" ? { list: block.items.map(inline) } : { text: inline(block.content) },
  )
}

function inline(nodes: CardInline[]): unknown[] {
  return nodes.map((node) => {
    if (node.kind === "text") return node.value
    if (node.kind === "math") return { math: node.value, display: node.display }
    if (node.kind === "ruby") return { ruby: node.base, reading: node.reading }
    return { [node.mark]: inline(node.children) }
  })
}

function one(source: string): unknown[] {
  const blocks = parseCardText(source)
  expect(blocks).toHaveLength(1)
  const block = blocks[0]
  if (block.kind !== "text") throw new Error("expected a text block")
  return inline(block.content)
}

describe("parseCardText markers", () => {
  it("reads each of the format bar's markers", () => {
    expect(one("**b**")).toEqual([{ bold: ["b"] }])
    expect(one("*i*")).toEqual([{ italic: ["i"] }])
    expect(one("__u__")).toEqual([{ underline: ["u"] }])
    expect(one("`c`")).toEqual([{ code: ["c"] }])
    expect(one("==h==")).toEqual([{ highlight: ["h"] }])
  })

  it("keeps the text around a marker in the same run", () => {
    expect(one("say **loud** now")).toEqual(["say ", { bold: ["loud"] }, " now"])
  })

  it("nests one marker inside another", () => {
    expect(one("**bold *and* more**")).toEqual([{ bold: ["bold ", { italic: ["and"] }, " more"] }])
  })

  it("reads the adjacent markers produced by combining bold and italic", () => {
    expect(one("***both***")).toEqual([{ bold: [{ italic: ["both"] }] }])
  })

  it("reads the repeated markers produced by pressing bold twice", () => {
    expect(one("****twice****")).toEqual([{ bold: [{ bold: ["twice"] }] }])
  })

  it("keeps two runs of the same marker separate rather than joining them", () => {
    expect(one("**a** and **b**")).toEqual([{ bold: ["a"] }, " and ", { bold: ["b"] }])
  })
})

describe("parseCardText literals", () => {
  it("leaves a lone marker alone", () => {
    expect(one("5 * 3")).toEqual(["5 * 3"])
    expect(one("a `quote")).toEqual(["a `quote"])
  })

  it("leaves a pair with spaces on the inside alone, so arithmetic survives", () => {
    expect(one("5 * 3 * 2")).toEqual(["5 * 3 * 2"])
    expect(one("a == b == c")).toEqual(["a == b == c"])
  })

  it("leaves an empty pair alone", () => {
    expect(one("****")).toEqual(["****"])
  })

  it("leaves a marker that never closes alone", () => {
    expect(one("**start of a thought")).toEqual(["**start of a thought"])
  })

  it("does not format inside a code span", () => {
    expect(one("`a **b** c`")).toEqual([{ code: ["a **b** c"] }])
  })
})

describe("parseCardText maths", () => {
  it("keeps a formula whole rather than reading markers into it", () => {
    expect(one("$5 * 3$")).toEqual([{ math: "5 * 3", display: false }])
  })

  it("wraps a formula in a marker", () => {
    expect(one("**$E=mc^2$**")).toEqual([{ bold: [{ math: "E=mc^2", display: false }] }])
  })

  it("pairs markers that sit either side of a formula", () => {
    expect(one("**a $x$ b**")).toEqual([{ bold: ["a ", { math: "x", display: false }, " b"] }])
  })

  it("keeps display maths as its own piece", () => {
    expect(one("$$E = mc^2$$")).toEqual([{ math: "E = mc^2", display: true }])
  })

  it("shows a formula inside a code span as the source it is", () => {
    expect(one("`$x$`")).toEqual([{ code: ["$x$"] }])
  })
})

describe("parseCardText ruby", () => {
  it("reads a reading over its base text", () => {
    expect(one("[頑固](がんこ)な")).toEqual([{ ruby: "頑固", reading: "がんこ" }, "な"])
  })

  it("keeps ruby inside a marker and flattens it for a table row", () => {
    expect(one("**[大空](おおぞら)**")).toEqual([{ bold: [{ ruby: "大空", reading: "おおぞら" }] }])
    expect(plainCardText("[大空](おおぞら)に")).toBe("大空(おおぞら)に")
  })

  it("leaves a pair with an ASCII base, or a broken one, as typed", () => {
    expect(one("a[i](x) [1](2) [漢字](かん(じ) [漢字]")).toEqual(["a[i](x) [1](2) [漢字](かん(じ) [漢字]"])
  })
})

describe("parseCardText ruby shared vectors", () => {
  const pairs = JSON.parse(
    readFileSync(
      new URL("../../../Mnemo.Infrastructure.Tests/Flashcards/Fixtures/ruby-pairs.json", import.meta.url),
      "utf8",
    ),
  ) as { text: string; ruby: boolean }[]

  const hasRuby = (source: string) => JSON.stringify(shape(source)).includes('"ruby"')

  it.each(pairs.map((p) => [p.text, p.ruby] as const))("%s", (text, ruby) => {
    expect(hasRuby(text)).toBe(ruby)
  })

  it("leaves a Latin-1 base, a link and an overflow image token as typed", () => {
    expect(one("[Mädchen](girl) [på](on)")).toEqual(["[Mädchen](girl) [på](on)"])
    expect(one("[日本語](https://example.com)")).toEqual(["[日本語](https://example.com)"])
  })
})

describe("parseCardText blocks", () => {
  it("keeps plain text with newlines as one run", () => {
    expect(one("first\nsecond\nthird")).toEqual(["first\nsecond\nthird"])
  })

  it("keeps a blank line inside a run rather than splitting it", () => {
    expect(one("first\n\nsecond")).toEqual(["first\n\nsecond"])
  })

  it("gathers consecutive bullet lines into one list", () => {
    expect(shape("- one\n- two\n- three")).toEqual([{ list: [["one"], ["two"], ["three"]] }])
  })

  it("formats and typesets inside a bullet", () => {
    expect(shape("- **a** and $x$")).toEqual([
      { list: [[{ bold: ["a"] }, " and ", { math: "x", display: false }]] },
    ])
  })

  it("keeps the text before and after a list out of it", () => {
    expect(shape("Because:\n- one\n- two\nThat is all")).toEqual([
      { text: ["Because:"] },
      { list: [["one"], ["two"]] },
      { text: ["That is all"] },
    ])
  })

  it("drops the empty line the bullet button leaves in front of a new list", () => {
    expect(shape("\n- one")).toEqual([{ list: [["one"]] }])
  })

  it("does not read a hyphen mid-line as a bullet", () => {
    expect(one("a - b")).toEqual(["a - b"])
  })

  it("never throws, whatever the input", () => {
    for (const input of ["", "*", "***", "`` ", "==", "__", "$", "$$", "- ", "\n\n\n", "**$**"]) {
      expect(() => parseCardText(input)).not.toThrow()
    }
  })
})

describe("plainCardText", () => {
  it("drops the markers and keeps the words", () => {
    expect(plainCardText("**ATP** is the *energy* currency of `cells`")).toBe(
      "ATP is the energy currency of cells",
    )
  })

  it("reads a formula out flat and leaves arithmetic alone", () => {
    expect(plainCardText("**$\\frac{a}{b}$** and 5 * 3")).toBe("a/b and 5 * 3")
  })

  it("lists its bullets one per line", () => {
    expect(plainCardText("Because:\n- ==one==\n- __two__")).toBe("Because:\none\ntwo")
  })
})

describe("markers inside words", () => {
  it("leaves a product written without spaces alone", () => {
    expect(plainCardText("2*3*4 = 24")).toBe("2*3*4 = 24")
  })

  it("leaves an underscore inside an identifier alone", () => {
    expect(plainCardText("snake__case__name")).toBe("snake__case__name")
  })

  it("leaves a doubled marker pressed into a word alone", () => {
    expect(plainCardText("a**b**c and x==y==z")).toBe("a**b**c and x==y==z")
  })

  it("still pairs a marker flanked by punctuation", () => {
    expect(plainCardText("(**bold**), **bold**, and **bold**.")).toBe("(bold), bold, and bold.")
  })

  it("still pairs a marker at either end of the text", () => {
    expect(plainCardText("**bold** then *soft*")).toBe("bold then soft")
  })

  it("drops a carriage return from an imported bullet", () => {
    expect(plainCardText("- one\r\n- two\r")).toBe("one\ntwo")
  })
})

describe("plainCardText maths", () => {
  it("leaves prices alone and flattens the real maths beside them", () => {
    expect(plainCardText("Pay $5 to user_a and $3 to b")).toBe("Pay $5 to user_a and $3 to b")
    expect(plainCardText("Pay $5 and see $x^2$")).toBe("Pay $5 and see x²")
  })

  it("shows an escaped dollar as a dollar", () => {
    expect(plainCardText("costs \\$5")).toBe("costs $5")
  })

  it("passes plain text through unchanged", () => {
    expect(plainCardText("no formulas here")).toBe("no formulas here")
  })

  it("flattens a fraction to a slash", () => {
    expect(plainCardText("The ratio is $\\frac{RT}{zF}$.")).toBe("The ratio is RT/zF.")
  })

  it("reads the arrows that start with left or right as arrows", () => {
    expect(plainCardText("$A \\rightarrow B \\leftarrow C$")).toBe("A → B ← C")
    expect(plainCardText("$p \\Rightarrow q \\leftrightarrow r$")).toBe("p ⇒ q ↔ r")
  })

  it("drops the sizing commands left and right around a bracket", () => {
    expect(plainCardText("$\\left(x\\right)$")).toBe("(x)")
    expect(plainCardText("$\\left[ x \\right]$")).toBe("[ x ]")
  })

  it("flattens a fraction nested inside another fraction's argument", () => {
    expect(plainCardText("$\\frac{\\frac{a}{b}}{c}$")).toBe("a/b/c")
  })

  it("reads greek letters as their symbols", () => {
    expect(plainCardText("$\\alpha \\cdot \\beta$")).toBe("α · β")
  })

  it("lowers and raises scripts that have a Unicode form", () => {
    expect(plainCardText("Define $K_m$ and $V_{max}$ for $x^2 + y^{n+1}$")).toBe("Define Kₘ and Vₘₐₓ for x² + yⁿ⁺¹")
  })

  it("marks a script that has no Unicode form plainly rather than gluing it on", () => {
    expect(plainCardText("$k_{cat}$ and $e^{i\\pi}$")).toBe("k_(cat) and e^(iπ)")
  })

  it("keeps named functions as their word", () => {
    expect(plainCardText("$\\ln x + \\sqrt{2}$")).toBe("ln x + √2")
  })

  it("flattens the spaced dollars older Anki imports stored", () => {
    expect(plainCardText("$ x^2 $")).toBe("x²")
    expect(plainCardText("$ \\frac{RT}{zF} $")).toBe("RT/zF")
  })

  it("reads a ring as composition and a raised ring as degrees", () => {
    expect(plainCardText("$f \\circ g$ at $90^\\circ$ or $45^{\\circ}$")).toBe("f ∘ g at 90° or 45°")
  })

  it("renders comparison and arithmetic symbols", () => {
    expect(plainCardText("$x \\leq y \\geq z \\pm 1 \\times 2 \\approx 3$")).toBe("x ≤ y ≥ z ± 1 × 2 ≈ 3")
  })

  it("drops \\text and similar wrappers down to their content", () => {
    expect(plainCardText("$-90\\,\\text{mV}$")).toBe("-90 mV")
  })

  it("keeps adjacent literal and maths regions readable", () => {
    expect(plainCardText("resting potential is $-90\\,\\text{mV}$, roughly")).toBe(
      "resting potential is -90 mV, roughly",
    )
  })

  it("flattens display maths the same as inline", () => {
    expect(plainCardText("$$\\frac{a}{b}$$")).toBe("a/b")
  })

  it("collapses the whitespace a flattened formula can leave behind", () => {
    expect(plainCardText("$\\quad\\quad x$")).toBe("x")
  })

  it("leaves a malformed, unclosed formula as literal text", () => {
    expect(plainCardText("$\\frac{1}{2 is unclosed")).toBe("$\\frac{1}{2 is unclosed")
  })
})
