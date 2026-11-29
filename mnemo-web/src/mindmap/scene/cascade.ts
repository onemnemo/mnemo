// Mirrors the desktop resolver property for property so a map looks the same in both apps.

import { branchToken } from "./tokens"
import type { ElementStyle, FontScale, NodeShape, StyleTemplate } from "../model/document"

export interface StyleContext {
  readonly depth: number
  readonly branchIndex: number
  readonly isRoot: boolean
}

export const FREE_CONTEXT: StyleContext = { depth: -1, branchIndex: -1, isRoot: false }

export interface ResolvedStyle {
  readonly fill: string
  readonly stroke: string
  readonly textColor: string
  readonly fontScale: FontScale
  readonly nodeShape: NodeShape
  readonly icon: string | null
  readonly branchColor: string | null
}

const NO_TEMPLATES: readonly StyleTemplate[] = []

const PAPER_FILLS: ReadonlySet<string> = new Set(["surface", "surfaceAlt", "stroke"])

export function resolveStyle(
  own: ElementStyle | null | undefined,
  context: StyleContext,
  chain: readonly StyleTemplate[] = NO_TEMPLATES,
): ResolvedStyle {
  let fill = own?.fill ?? null
  let stroke = own?.stroke ?? null
  let textColor = own?.textColor ?? null
  let fontScale = own?.fontScale ?? null
  let nodeShape = own?.nodeShape ?? null
  let icon = own?.icon ?? null

  // Any template in the chain that turns on branch colouring enables it. None can turn it off.
  let branchColor: string | null = null
  if (context.depth >= 1 && context.branchIndex >= 0) {
    for (const template of chain) {
      if (template.branchColors === "byBranch") {
        branchColor = branchToken(context.branchIndex)
        break
      }
    }
  }

  // Template rules describe tree positions so a free element keeps its own style and the theme.
  if (context.depth >= 0) {
    for (const template of chain) {
      const rule = context.isRoot ? template.rootStyle : depthRuleStyle(template, context.depth)

      fill ??= rule?.fill ?? null
      textColor ??= rule?.textColor ?? null
      fontScale ??= rule?.fontScale ?? null
      nodeShape ??= rule?.nodeShape ?? null
      icon ??= rule?.icon ?? null

      let templateStroke = rule?.stroke ?? null
      if (templateStroke === null && branchColor !== null && template.branchColors === "byBranch") {
        templateStroke = branchColor
      }
      stroke ??= templateStroke
    }
  }

  if (branchColor !== null) {
    stroke ??= branchColor
  }

  if (
    context.isRoot &&
    own?.stroke != null &&
    (nodeShape ?? "card") === "card" &&
    fill !== null &&
    !PAPER_FILLS.has(fill)
  ) {
    fill = own.stroke
  }

  return {
    fill: fill ?? "surface",
    stroke: stroke ?? "stroke",
    textColor: textColor ?? "textPrimary",
    fontScale: fontScale ?? "m",
    nodeShape: nodeShape ?? "card",
    icon,
    branchColor,
  }
}

function depthRuleStyle(template: StyleTemplate, depth: number): ElementStyle | null {
  for (const rule of template.depthRules ?? []) {
    const min = rule.minDepth ?? 0
    if (depth >= min && (rule.maxDepth == null || depth <= rule.maxDepth)) {
      return rule.style
    }
  }
  return null
}

// The document template is always included so every node gets some rules.
export function templateChain(
  clusterTemplateId: string | null | undefined,
  documentTemplate: StyleTemplate,
  byId: ReadonlyMap<string, StyleTemplate>,
): readonly StyleTemplate[] {
  const cluster = clusterTemplateId ? byId.get(clusterTemplateId) : undefined
  return cluster && cluster.id !== documentTemplate.id ? [cluster, documentTemplate] : [documentTemplate]
}
