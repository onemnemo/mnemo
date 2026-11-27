import { describe, expect, it } from "vitest"

import type { TranslateFn } from "@/i18n/types"

import { templateName } from "./template-names"

const t: TranslateFn = (ns, key) => `${ns}.${key}`

describe("templateName", () => {
  it("translates a built-in template that still has its shipped name", () => {
    expect(templateName(t, { id: "dawn-classic", name: "Dawn Classic" })).toBe("Mindmap.BuiltInTemplateDawnClassic")
    expect(templateName(t, { id: "org-chart", name: "Org Chart" })).toBe("Mindmap.BuiltInTemplateOrgChart")
  })

  it("shows the name the user gave a built-in template", () => {
    expect(templateName(t, { id: "study", name: "Exam notes" })).toBe("Exam notes")
  })

  it("leaves a template the user saved alone, even when it is called Study", () => {
    expect(templateName(t, { id: "5e0c", name: "Study" })).toBe("Study")
  })
})
