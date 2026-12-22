import { readdirSync, readFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

import { expect, it } from "vitest"

const SRC = fileURLToPath(new URL("..", import.meta.url))

it("turns ligatures off wherever a rule sets the mono font, which draws -> over the letter before it", () => {
  const sheets = (readdirSync(SRC, { recursive: true }) as string[]).filter((file) => file.endsWith(".css"))
  const missing = sheets.flatMap((file) =>
    [...readFileSync(path.join(SRC, file), "utf8").matchAll(/([^{}]*)\{([^{}]*)\}/g)]
      .filter(([, , body]) => body.includes("font-family: var(--font-mono)") && !body.includes("font-variant-ligatures: none"))
      .map(([, selector]) => `${file}: ${selector.trim()}`),
  )
  expect(sheets.length).toBeGreaterThan(5)
  expect(missing).toEqual([])
})
