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
  // A bare name such as search shadows the lucide glyph of the same name.
  const key = path.replace(/^.*\/assets\/icons\//, "").replace(/\.svg$/, "")
  RAW.set(key, content)
}
for (const [path, content] of Object.entries(brandingModules)) {
  const key = path.replace(/^.*\/assets\//, "").replace(/\.svg$/, "")
  RAW.set(key, content)
}

const LUCIDE = new Map<string, LucideIcon>(Object.entries(LUCIDE_SET))

function normalizeSvg(raw: string, preserveColors: boolean): string {
  let svg = raw
    .replace(/^﻿/, "")
    .replace(/<\?xml[^>]*\?>/gi, "")
    .replace(/<!--[\s\S]*?-->/g, "")
    .trim()

  svg = svg.replace(/<svg\b([^>]*)>/i, (_match, attrs: string) => `<svg${attrs.replace(/\s(?:width|height)="[^"]*"/gi, "")}>`)

  if (!preserveColors) {
    // Design tokens stay because a knockout glyph needs the theme colour to cut out the page.
    svg = svg.replace(/\b(fill|stroke)="(?!none"|currentColor"|var\()[^"]*"/gi, '$1="currentColor"')
  }

  return svg
}

const escapeAttr = (value: string) => value.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;")

function nodeToSvg(node: IconNode, stroke: number): string {
  const shapes = node
    .map(([tag, { key: _key, ...attrs }]) => `<${tag} ${Object.entries(attrs).map(([k, v]) => `${k}="${escapeAttr(String(v))}"`).join(" ")}/>`)
    .join("")
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${stroke}" stroke-linecap="round" stroke-linejoin="round">${shapes}</svg>`
}

const cache = new Map<string, string>()

export const isMark = (name: string) => name.startsWith("mark-")

// A stroke width replaces the art's own so drawn line art matches the lucide glyphs.
export function getIconMarkup(name: string, preserveColors = false, strokeWidth?: number): string | null {
  const stroke = preserveColors ? undefined : strokeWidth
  const cacheKey = `${preserveColors ? "p" : "n"}:${stroke ?? ""}:${name}`
  const cached = cache.get(cacheKey)
  if (cached !== undefined) return cached

  // Aliased names draw the lucide glyph as markup for DOM-built chrome.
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

export function getLucideIcon(name: string): LucideIcon | null {
  return LUCIDE.get(LUCIDE_ALIASES[name] ?? name) ?? null
}

export const isAliased = (name: string) => name in LUCIDE_ALIASES

export function hasIcon(name: string): boolean {
  return RAW.has(name) || LUCIDE.has(LUCIDE_ALIASES[name] ?? name)
}

// Kept loose on purpose. Names come from a file tree and from lucide so a union would need generating.
export type IconName = string
