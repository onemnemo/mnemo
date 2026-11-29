const files = new Map<string, Promise<string | null>>()

export async function inlineFonts(families: readonly string[]): Promise<string> {
  const wanted = new Set(families.map((family) => family.toLowerCase()))
  const rules: string[] = []

  for (const sheet of Array.from(document.styleSheets)) {
    let list: CSSRuleList
    try {
      list = sheet.cssRules
    } catch {
      // A stylesheet from another origin cannot be read. Skip it.
      continue
    }

    for (const rule of Array.from(list)) {
      if (!isFontFace(rule)) {
        continue
      }
      const family = rule.style.getPropertyValue("font-family").replace(/["']/g, "").trim()
      if (!wanted.has(family.toLowerCase())) {
        continue
      }
      rules.push(rule.cssText)
    }
  }

  const inlined = await Promise.all(rules.map(embed))
  return inlined.filter((rule): rule is string => rule !== null).join("\n")
}

function isFontFace(rule: CSSRule): rule is CSSFontFaceRule {
  return rule.constructor.name === "CSSFontFaceRule" || rule.type === 5
}

const URL_IN_SRC = /url\(\s*(?:"([^"]*)"|'([^']*)'|([^)\s]*))\s*\)/

async function embed(cssText: string): Promise<string | null> {
  const match = URL_IN_SRC.exec(cssText)
  const href = match?.[1] ?? match?.[2] ?? match?.[3]
  if (!href) {
    return null
  }
  if (href.startsWith("data:")) {
    return cssText
  }

  const data = await fetchFont(href)
  return data === null ? null : cssText.replace(URL_IN_SRC, `url("${data}")`)
}

function fetchFont(href: string): Promise<string | null> {
  const known = files.get(href)
  if (known) {
    return known
  }

  const pending = read(href)
  files.set(href, pending)
  return pending
}

async function read(href: string): Promise<string | null> {
  try {
    const response = await fetch(href)
    if (!response.ok) {
      return null
    }
    const blob = await response.blob()
    return await new Promise<string | null>((resolve) => {
      const reader = new FileReader()
      reader.onload = () => resolve(typeof reader.result === "string" ? reader.result : null)
      reader.onerror = () => resolve(null)
      reader.readAsDataURL(blob)
    })
  } catch {
    return null
  }
}
