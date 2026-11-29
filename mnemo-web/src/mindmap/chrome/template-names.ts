import type { TranslateFn } from "@/i18n/types"

import type { StyleTemplate } from "../model/document"

const BUILT_IN: Readonly<Record<string, { name: string; key: string }>> = {
  "dawn-classic": { name: "Dawn Classic", key: "BuiltInTemplateDawnClassic" },
  "rainbow-branches": { name: "Rainbow Branches", key: "BuiltInTemplateRainbowBranches" },
  monochrome: { name: "Monochrome", key: "BuiltInTemplateMonochrome" },
  study: { name: "Study", key: "BuiltInTemplateStudy" },
  "org-chart": { name: "Org Chart", key: "BuiltInTemplateOrgChart" },
  blueprint: { name: "Blueprint", key: "BuiltInTemplateBlueprint" },
}

export function templateName(t: TranslateFn, template: Pick<StyleTemplate, "id" | "name">): string {
  const known = BUILT_IN[template.id]
  return known && known.name === template.name ? t("Mindmap", known.key) : template.name
}
