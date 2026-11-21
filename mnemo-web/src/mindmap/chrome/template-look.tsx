import type { StyleTemplate } from "../model/document"
import { branchColor, cssColor } from "../scene/tokens"

/** What a template looks like as a handful of colours, read from the template itself. */
export interface TemplateLook {
  root: string
  rootInk: string
  /** Four branch colours: the theme's hues when the template colours by branch, one neutral otherwise. */
  branches: readonly [string, string, string, string]
  /** Right-angled links, which the preview draws as a chart. */
  chart: boolean
  dashed: boolean
}

const NEUTRAL = "var(--ink-3)"

export function templateLook(template: StyleTemplate): TemplateLook {
  const byBranch = template.branchColors === "byBranch"
  return {
    root: cssColor(template.rootStyle?.fill) ?? "var(--solid)",
    rootInk: cssColor(template.rootStyle?.textColor) ?? "var(--solid-fg)",
    branches: byBranch
      ? [branchColor(0), branchColor(1), branchColor(2), branchColor(3)]
      : [NEUTRAL, NEUTRAL, NEUTRAL, NEUTRAL],
    chart: template.edgeDefaults?.routing === "orthogonal",
    dashed: template.edgeDefaults?.line === "dashed",
  }
}

/** Four dots that tell one template from another: the root, then the first three branch colours. */
export function TemplateDots({ template, size = 9 }: { template: StyleTemplate; size?: number }) {
  const look = templateLook(template)
  return (
    <span className="flex shrink-0 gap-[3px]" aria-hidden>
      {[look.root, ...look.branches.slice(0, 3)].map((color, slot) => (
        <span
          key={slot}
          className="rounded-full shadow-[inset_0_0_0_1px_var(--line-soft)]"
          style={{ background: color, width: size, height: size }}
        />
      ))}
    </span>
  )
}

/** A small map drawn in the template's own colours. */
export function TemplatePreview({ template, width = 128, height = 52 }: { template: StyleTemplate; width?: number; height?: number }) {
  const look = templateLook(template)
  const w = width
  const h = height
  const cx = w / 2
  const cy = h / 2
  const dash = look.dashed ? "3 2.5" : undefined

  if (look.chart) {
    const xs = [w * 0.2, w * 0.4, w * 0.6, w * 0.8]
    return (
      <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} fill="none" aria-hidden>
        {xs.map((x, i) => (
          <g key={i}>
            <path d={`M${cx} ${cy - 8}V${cy + 2}H${x}V${cy + 10}`} stroke={look.branches[i]} strokeWidth={1.3} strokeDasharray={dash} />
            <rect x={x - 9} y={cy + 10} width={18} height={8} rx={2.5} stroke={look.branches[i]} strokeWidth={1.2} />
          </g>
        ))}
        <rect x={cx - 18} y={cy - 20} width={36} height={12} rx={4} fill={look.root} />
      </svg>
    )
  }

  const leaves = [
    [w * 0.14, h * 0.24],
    [w * 0.14, h * 0.76],
    [w * 0.86, h * 0.24],
    [w * 0.86, h * 0.76],
  ]
  return (
    <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} fill="none" aria-hidden>
      {leaves.map(([x, y], i) => {
        const left = x < cx
        const sx = left ? cx - 18 : cx + 18
        const ex = x + (left ? 11 : -11)
        const d = `M${sx} ${cy}C${(sx + x) / 2} ${cy} ${(sx + x) / 2} ${y} ${ex} ${y}`
        return (
          <g key={i}>
            <path d={d} stroke={look.branches[i]} strokeWidth={1.6} strokeDasharray={dash} />
            <rect x={x - 11} y={y - 4.5} width={22} height={9} rx={3} stroke={look.branches[i]} strokeWidth={1.2} />
          </g>
        )
      })}
      <rect x={cx - 18} y={cy - 7} width={36} height={14} rx={5} fill={look.root} />
      <rect x={cx - 10} y={cy - 1} width={20} height={2} rx={1} fill={look.rootInk} opacity={0.85} />
    </svg>
  )
}
