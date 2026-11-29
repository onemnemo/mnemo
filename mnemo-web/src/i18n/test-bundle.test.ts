import { describe, expect, it } from "vitest"

import { findModuleEnglishBundles } from "./test-bundle"

describe("findModuleEnglishBundles", () => {
  it("finds a non-trivial number of module bundles", () => {
    expect(findModuleEnglishBundles().length).toBeGreaterThan(7)
  })
})
