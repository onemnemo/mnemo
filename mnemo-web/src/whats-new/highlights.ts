import type { ReactNode } from "react"

export interface HighlightMedia {
  kind: "image" | "video"
  /** A path under `public/whats-new/`, such as `/whats-new/0.9/occlusion.webp`. */
  src: string
  /** The still a clip shows before it plays. */
  poster?: string
  alt: string
  /** Drawn in place of `src`. Only the developer preview sets it. */
  art?: (playing: boolean) => ReactNode
}

export interface Highlight {
  id: string
  title: string
  /** One or two lines. */
  description: string
  media?: HighlightMedia
  /** Listed under the title when no highlight in the release has media. */
  bullets?: string[]
}

/**
 * What the dialog shows after an update, keyed by the release's base version (`0.9.0`, with no
 * prerelease tag). A release with no entry opens no dialog. Release content, so it is English only
 * and lives here rather than in the language files.
 */
export const HIGHLIGHTS: Readonly<Record<string, readonly Highlight[]>> = {}

export function highlightsFor(version: string, table: Readonly<Record<string, readonly Highlight[]>> = HIGHLIGHTS): readonly Highlight[] {
  return table[baseVersion(version)] ?? []
}

/** `0.9.0-beta.2+abc` as `0.9.0`: what a release is called whatever build of it is running. */
export function baseVersion(version: string): string {
  return version.split("+")[0]!.split("-")[0]!
}
