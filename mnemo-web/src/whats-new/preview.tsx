import { useUpdateStore } from "@/updates/store"

import type { Highlight } from "./highlights"
import { HeroDrawing } from "./preview-art"
import { newestReleaseNotes, releaseNotesFor } from "./releases"
import { useWhatsNewStore } from "./store"

/** Stand-in content for looking at the dialog. Not a release, and never shown to a user. */
export const PREVIEW_HIGHLIGHTS: readonly Highlight[] = [
  {
    id: "look",
    title: "A calmer Mnemo",
    description: "A cleaner sidebar, quieter menus and a darker dark theme. Everything is where you left it.",
    media: { kind: "image", src: "", alt: "The Mnemo window with a page open", art: () => <HeroDrawing art="window" /> },
  },
  {
    id: "occlusion",
    title: "Image occlusion cards",
    description: "Cover parts of a diagram and test yourself on what is underneath. Build them from any image.",
    media: { kind: "image", src: "", alt: "A diagram with two labels covered", art: () => <HeroDrawing art="occlusion" /> },
  },
  {
    id: "pdf",
    title: "Export a page as PDF",
    description: "From the page menu. Keeps your layout, tables and equations.",
    media: {
      kind: "video",
      src: "",
      alt: "A page being exported as a PDF",
      art: (playing) => <HeroDrawing art="pdf" playing={playing} />,
    },
  },
]

export const PREVIEW_HIGHLIGHTS_PLAIN: readonly Highlight[] = [
  {
    id: "plain",
    title: "Fixes and small improvements",
    description: "",
    bullets: ["A release with no pictures lists what changed", "The hero is left out"],
  },
]

/** Opens the dialog with placeholder highlights. The notes fall back to the newest section when the build has none. */
export function previewWhatsNew(plain = false): void {
  const version = useUpdateStore.getState().status?.version ?? "0.9.0"
  useWhatsNewStore.getState().open({
    kind: "update",
    version,
    highlights: plain ? PREVIEW_HIGHLIGHTS_PLAIN : PREVIEW_HIGHLIGHTS,
    notes: releaseNotesFor(version) ?? newestReleaseNotes(),
    record: false,
  })
}
