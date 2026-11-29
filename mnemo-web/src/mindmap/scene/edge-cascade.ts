// The canvas defaults sit above the templates so a toolbar branch style sticks on templates that set one.

import { branchWidth } from "./branch-width"
import type {
  ArrowCap,
  EdgeKind,
  EdgeRouting,
  EdgeStyle,
  EdgeWidthProfile,
  LineStyle,
  StyleTemplate,
} from "../model/document"

export interface ResolvedEdgeStyle {
  readonly line: LineStyle
  readonly widthProfile: EdgeWidthProfile
  readonly routing: EdgeRouting
  readonly startCap: ArrowCap
  readonly endCap: ArrowCap
  readonly color: string | null
  readonly thickness: number | null
}

const HIERARCHY_DEFAULTS: ResolvedEdgeStyle = {
  line: "solid",
  widthProfile: "uniform",
  routing: "curve",
  startCap: "none",
  endCap: "none",
  color: null,
  thickness: null,
}

const LINK_DEFAULTS: ResolvedEdgeStyle = {
  ...HIERARCHY_DEFAULTS,
  line: "dashed",
  endCap: "arrow",
}

const NO_TEMPLATES: readonly StyleTemplate[] = []

export function resolveEdgeStyle(
  own: EdgeStyle | null | undefined,
  kind: EdgeKind,
  canvasDefaults: EdgeStyle | null | undefined,
  chain: readonly StyleTemplate[] = NO_TEMPLATES,
): ResolvedEdgeStyle {
  let line = own?.line ?? canvasDefaults?.line ?? null
  let widthProfile = own?.widthProfile ?? canvasDefaults?.widthProfile ?? null
  let routing = own?.routing ?? canvasDefaults?.routing ?? null
  let startCap = own?.startCap ?? canvasDefaults?.startCap ?? null
  let endCap = own?.endCap ?? canvasDefaults?.endCap ?? null
  let color = own?.color ?? canvasDefaults?.color ?? null
  let thickness = own?.thickness ?? canvasDefaults?.thickness ?? null

  for (const template of chain) {
    const rule = template.edgeDefaults
    if (!rule) {
      continue
    }
    line ??= rule.line ?? null
    widthProfile ??= rule.widthProfile ?? null
    routing ??= rule.routing ?? null
    startCap ??= rule.startCap ?? null
    endCap ??= rule.endCap ?? null
    color ??= rule.color ?? null
    thickness ??= rule.thickness ?? null
  }

  const base = kind === "link" ? LINK_DEFAULTS : HIERARCHY_DEFAULTS
  return {
    line: line ?? base.line,
    widthProfile: widthProfile ?? base.widthProfile,
    routing: routing ?? base.routing,
    startCap: startCap ?? base.startCap,
    endCap: endCap ?? base.endCap,
    color,
    thickness,
  }
}

export interface RibbonWidths {
  readonly fromWidth: number
  readonly toWidth: number
}

// A thickness scales both ends so the taper stays.
export function ribbonWidths(fromDepth: number, toDepth: number, thickness: number | null): RibbonWidths {
  const from = branchWidth(fromDepth)
  const to = branchWidth(toDepth)
  const scale = thickness && from > 0 ? thickness / from : 1
  return { fromWidth: from * scale, toWidth: to * scale }
}
