import type { ReactNode } from "react"

import { baseVersion } from "./changelog"

export interface HighlightMedia {
  kind: "image" | "video"
  /** A path under `public/whats-new/`, such as `/whats-new/0-9/occlusion.webp`. Folder names have no dots, because macOS codesign reads a dotted folder as a bundle. */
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
export const HIGHLIGHTS: Readonly<Record<string, readonly Highlight[]>> = {
  "0.9.0": [
    {
      id: "look",
      title: "New design",
      description: "Every page, menu and dialog has been redrawn.",
      media: { kind: "image", src: "/whats-new/0-9/look.webp", alt: "A note open in the redesigned window" },
    },
    {
      id: "tabs",
      title: "Tabs",
      description: "All content in the app is now available as tabs.",
      media: { kind: "image", src: "/whats-new/0-9/tabs.webp", alt: "Notes, a deck and a mind map open as tabs in the title bar" },
    },
    {
      id: "search",
      title: "Search",
      description: "Search now includes content across notes, cards and maps.",
      media: { kind: "image", src: "/whats-new/0-9/search.webp", alt: "Search results from notes, cards and maps with a preview" },
    },
    {
      id: "peek",
      title: "Side peek",
      description: "Notes, maps and decks can now open beside the page you are on.",
      media: { kind: "image", src: "/whats-new/0-9/peek.webp", alt: "A note with a mind map open in the side peek" },
    },
  ],
}

export function highlightsFor(version: string, table: Readonly<Record<string, readonly Highlight[]>> = HIGHLIGHTS): readonly Highlight[] {
  return table[baseVersion(version)] ?? []
}
