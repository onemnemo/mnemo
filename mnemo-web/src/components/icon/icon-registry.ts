// Icon registry: the single place that decides what an icon name resolves to.
//
// Two sources, one namespace.
//
//   "sidebar/overview"         a project SVG, from src/assets/icons/<category>/<name>.svg
//   "house", "search"          a lucide glyph, from the curated set in lucide-set.ts
//
// Project art wins where the two meet: a file dropped at the root of the icons folder claims a
// bare name and shadows the lucide glyph of the same name. A project name listed in
// LUCIDE_ALIASES is the other way round: it has no art of its own and draws the lucide glyph, so
// the whole set shares one weight.
//
// Keeping the lookup here rather than importing lucide at call sites is the point. Size and
// stroke normalise in one component, and nothing downstream has to know which source it got.

import type { LucideIcon } from "lucide-react"

import { LUCIDE_ALIASES } from "./lucide-aliases"
import { LUCIDE_NODES, type IconNode } from "./lucide-nodes"
import { LUCIDE_SET } from "./lucide-set"

const iconModules = import.meta.glob("../../assets/icons/**/*.svg", {
  query: "?raw",
  import: "default",
  eager: true,
}) as Record<string, string>

const brandingModules = import.meta.glob("../../assets/branding/**/*.svg", {
  query: "?raw",
  import: "default",
  eager: true,
}) as Record<string, string>

const RAW = new Map<string, string>()
for (const [path, content] of Object.entries(iconModules)) {
  // ".../assets/icons/sidebar/overview.svg" -> "sidebar/overview"
  // ".../assets/icons/search.svg"           -> "search"        (shadows lucide)
  const key = path.replace(/^.*\/assets\/icons\//, "").replace(/\.svg$/, "")
  RAW.set(key, content)
}
for (const [path, content] of Object.entries(brandingModules)) {
  // ".../assets/branding/logo-full.svg" -> "branding/logo-full"
  const key = path.replace(/^.*\/assets\//, "").replace(/\.svg$/, "")
  RAW.set(key, content)
}

const LUCIDE = new Map<string, LucideIcon>(Object.entries(LUCIDE_SET))

function normalizeSvg(raw: string, preserveColors: boolean): string {
  let svg = raw
    .replace(/^﻿/, "") // strip BOM
    .replace(/<\?xml[^>]*\?>/gi, "")
    .replace(/<!--[\s\S]*?-->/g, "")
    .trim()

  // Drop root width/height so the component owns sizing (the viewBox scales content).
  svg = svg.replace(/<svg\b([^>]*)>/i, (_match, attrs: string) => `<svg${attrs.replace(/\s(?:width|height)="[^"]*"/gi, "")}>`)

  if (!preserveColors) {
    // Concrete fill/stroke colors -> currentColor, leaving "none", existing currentColor and a
    // design token reference. A token is already the theme's answer, which is what a knockout
    // glyph uses to cut the page colour out of its own ink.
    svg = svg.replace(/\b(fill|stroke)="(?!none"|currentColor"|var\()[^"]*"/gi, '$1="currentColor"')
  }

  return svg
}

const escapeAttr = (value: string) => value.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;")

/** A lucide glyph's shape data as an svg string, with the root attributes AppIcon draws it with. */
function nodeToSvg(node: IconNode, stroke: number): string {
  const shapes = node
    .map(([tag, { key: _key, ...attrs }]) => `<${tag} ${Object.entries(attrs).map(([k, v]) => `${k}="${escapeAttr(String(v))}"`).join(" ")}/>`)
    .join("")
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${stroke}" stroke-linecap="round" stroke-linejoin="round">${shapes}</svg>`
}

const cache = new Map<string, string>()

/** Page marks keep the lighter weight they are drawn at. */
export const isMark = (name: string) => name.startsWith("mark-")

/**
 * Normalized inline SVG markup for a project icon, or null when the name is not one. A stroke
 * width replaces the art's own, so drawn line art matches the lucide glyphs around it.
 */
export function getIconMarkup(name: string, preserveColors = false, strokeWidth?: number): string | null {
  const stroke = preserveColors ? undefined : strokeWidth
  const cacheKey = `${preserveColors ? "p" : "n"}:${stroke ?? ""}:${name}`
  const cached = cache.get(cacheKey)
  if (cached !== undefined) return cached

  // An aliased name has no art of its own; DOM-built chrome gets the lucide glyph as markup.
  const node = LUCIDE_NODES[LUCIDE_ALIASES[name] ?? ""]
  const raw = node === undefined ? RAW.get(name) : nodeToSvg(node, stroke ?? 1.75)
  if (raw === undefined) return null

  let normalized = normalizeSvg(raw, preserveColors)
  if (stroke !== undefined) {
    normalized = normalized.replace(/<svg\b[^>]*>/i, (root) => root.replace(/\sstroke-width="[^"]*"/i, ` stroke-width="${stroke}"`))
  }
  cache.set(cacheKey, normalized)
  return normalized
}

/** The lucide component for a name, or null when no glyph goes by it. */
export function getLucideIcon(name: string): LucideIcon | null {
  return LUCIDE.get(LUCIDE_ALIASES[name] ?? name) ?? null
}

/** True for a project name that draws a lucide glyph instead of art of its own. */
export const isAliased = (name: string) => name in LUCIDE_ALIASES

export function hasIcon(name: string): boolean {
  return RAW.has(name) || LUCIDE.has(LUCIDE_ALIASES[name] ?? name)
}

/** Loose on purpose: names come from both a file tree and lucide, so a union would be generated, not written. */
export type IconName = string
