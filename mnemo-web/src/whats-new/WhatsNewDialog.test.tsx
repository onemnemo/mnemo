// @vitest-environment jsdom

import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("@/components/icon/AppIcon", () => ({ AppIcon: () => null }))
vi.mock("@/i18n/useT", () => ({
  useT: () => (_ns: string, key: string, params?: Record<string, string | number>) =>
    params?.version !== undefined ? `${key}:${String(params.version)}` : key,
}))
vi.mock("@/lib/external", () => ({ openExternally: vi.fn() }))

import { openExternally } from "@/lib/external"

import type { ChangelogRelease } from "./changelog"
import type { Highlight } from "./highlights"
import { WhatsNewDialog } from "./WhatsNewDialog"

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const WITH_MEDIA: Highlight[] = [
  { id: "a", title: "First", description: "One", media: { kind: "image", src: "/a.webp", alt: "A" } },
  { id: "b", title: "Second", description: "Two", media: { kind: "image", src: "/b.webp", alt: "B" } },
  { id: "c", title: "Third", description: "Three", media: { kind: "image", src: "/c.webp", alt: "C" } },
]

const PLAIN: Highlight[] = [{ id: "p", title: "Small fixes", description: "", bullets: ["One thing", "Another thing"] }]

const NOTES: ChangelogRelease = {
  version: "0.9.0",
  summary: "Back up your data first.",
  groups: [
    { kind: "new", heading: null, paragraphs: [], items: [{ area: "Notes", text: "Something new." }] },
    { kind: "removed", heading: null, paragraphs: [], items: [{ area: null, text: "Something gone." }] },
    { kind: "other", heading: "Upgrading from 0.6.x", paragraphs: ["Download it directly."], items: [] },
  ],
}

let container: HTMLDivElement
let root: Root
const onClose = vi.fn()

beforeEach(() => {
  container = document.createElement("div")
  document.body.append(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
  vi.clearAllMocks()
})

async function render(highlights: Highlight[], notes: ChangelogRelease | null = NOTES) {
  await act(async () => {
    root.render(<WhatsNewDialog version="0.9.0+abc" highlights={highlights} notes={notes} onClose={onClose} />)
  })
}

const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]')!
const text = () => dialog().textContent ?? ""

function button(label: string): HTMLButtonElement {
  const found = [...dialog().querySelectorAll("button")].find(
    (b) => b.textContent === label || b.getAttribute("aria-label") === label,
  )
  expect(found, `no button reads ${label}`).toBeDefined()
  return found!
}

/** The title of the highlight that is on screen: the others sit in inert slides. */
function shownTitle(): string {
  return [...dialog().querySelectorAll("h2")]
    .filter((h) => !h.closest("[inert]"))
    .map((h) => h.textContent)
    .join("|")
}

async function click(el: HTMLElement) {
  await act(async () => {
    el.click()
  })
}

function press(key: string) {
  act(() => {
    document.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }))
  })
}

describe("a release with media", () => {
  it("names the dialog by version and starts on the first highlight", async () => {
    await render(WITH_MEDIA)
    expect(dialog().getAttribute("aria-label")).toBe("WhatsNewTitle:0.9.0")
    expect(shownTitle()).toBe("First")
    expect(document.querySelectorAll("img")).toHaveLength(3)
    expect(dialog().querySelectorAll('[role="group"] button')).toHaveLength(3)
  })

  it("steps with Next and Back and turns the last Next into Got it", async () => {
    await render(WITH_MEDIA)
    await click(button("Next"))
    expect(shownTitle()).toBe("Second")
    await click(button("Next"))
    expect(shownTitle()).toBe("Third")
    expect(button("WhatsNewGotIt")).toBeDefined()
    expect([...dialog().querySelectorAll("button")].some((b) => b.textContent === "Next")).toBe(false)
    await click(button("Back"))
    expect(shownTitle()).toBe("Second")
  })

  it("steps from the dots", async () => {
    await render(WITH_MEDIA)
    await click(dialog().querySelectorAll<HTMLElement>('[role="group"] button')[2]!)
    expect(shownTitle()).toBe("Third")
  })

  it("steps with Left and Right and stays inside the first and last", async () => {
    await render(WITH_MEDIA)
    press("ArrowLeft")
    expect(shownTitle()).toBe("First")
    press("ArrowRight")
    press("ArrowRight")
    press("ArrowRight")
    expect(shownTitle()).toBe("Third")
    press("ArrowLeft")
    expect(shownTitle()).toBe("Second")
  })

  it("runs the primary button on Enter and closes on the last step", async () => {
    await render(WITH_MEDIA)
    press("Enter")
    expect(shownTitle()).toBe("Second")
    press("Enter")
    press("Enter")
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it("closes on Escape and from the close button", async () => {
    await render(WITH_MEDIA)
    press("Escape")
    expect(onClose).toHaveBeenCalledTimes(1)
    await click(button("Close"))
    expect(onClose).toHaveBeenCalledTimes(2)
  })

  it("leaves Enter to a focused button", async () => {
    await render(WITH_MEDIA)
    const seeNotes = button("WhatsNewSeeNotes")
    seeNotes.focus()
    act(() => {
      seeNotes.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }))
    })
    expect(shownTitle()).toBe("First")
  })
})

describe("the release notes view", () => {
  it("swaps into the notes inside the same dialog", async () => {
    await render(WITH_MEDIA)
    await click(button("WhatsNewSeeNotes"))
    expect(document.querySelectorAll('[role="dialog"]')).toHaveLength(1)
    expect(text()).toContain("ReleaseNotesTitle")
    expect(text()).toContain("ReleaseNotesNew")
    expect(text()).toContain("ReleaseNotesRemoved")
    expect(text()).toContain("Something gone.")
    expect(text()).toContain("Notes. Something new.")
    expect(text()).toContain("Back up your data first.")
    expect(text()).toContain("Upgrading from 0.6.x")
    expect(text()).toContain("Download it directly.")
    expect(text()).not.toContain("First")
  })

  it("returns to the highlights on Back and on Escape, and closes from its close button", async () => {
    await render(WITH_MEDIA)
    await click(button("WhatsNewSeeNotes"))
    await click(button("Back"))
    expect(shownTitle()).toBe("First")

    await click(button("WhatsNewSeeNotes"))
    press("Escape")
    expect(shownTitle()).toBe("First")
    expect(onClose).not.toHaveBeenCalled()

    await click(button("WhatsNewSeeNotes"))
    await click(button("Close"))
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it("closes on a click on the backdrop, where Escape only steps back", async () => {
    await render(WITH_MEDIA)
    await click(button("WhatsNewSeeNotes"))
    await click(dialog().previousElementSibling as HTMLElement)
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it("links to the older versions on GitHub", async () => {
    await render(WITH_MEDIA)
    await click(button("WhatsNewSeeNotes"))
    await click(button("ReleaseNotesOlder"))
    expect(openExternally).toHaveBeenCalledWith("https://github.com/onemnemo/mnemo/releases")
  })

  it("says so when the changelog has no section for the version", async () => {
    await render(WITH_MEDIA, null)
    await click(button("WhatsNewSeeNotes"))
    expect(text()).toContain("ReleaseNotesEmpty")
  })
})

describe("focus", () => {
  it("puts focus on the main button once open, and gives it back to the opener on close", async () => {
    const opener = document.createElement("button")
    document.body.append(opener)
    opener.focus()
    await render(PLAIN)
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 5))
    })
    expect(document.activeElement).toBe(button("WhatsNewGotIt"))
    act(() => root.render(null))
    expect(document.activeElement).toBe(opener)
    opener.remove()
  })

  it("leaves focus alone while suspended", async () => {
    await act(async () => {
      root.render(<WhatsNewDialog version="0.9.0" highlights={PLAIN} notes={NOTES} suspended onClose={onClose} />)
      await new Promise((resolve) => setTimeout(resolve, 5))
    })
    expect(document.activeElement).not.toBe(button("WhatsNewGotIt"))
  })
})

describe("a release with no media", () => {
  it("drops the hero and lists the bullets", async () => {
    await render(PLAIN)
    expect(dialog().querySelector("img, video")).toBeNull()
    expect(text()).toContain("One thing")
    expect(text()).toContain("Another thing")
    expect(button("WhatsNewGotIt")).toBeDefined()
  })

  it("has no dots and no Back with one highlight", async () => {
    await render(PLAIN)
    expect(dialog().querySelector('[role="group"]')).toBeNull()
    expect([...dialog().querySelectorAll("button")].some((b) => b.textContent === "Back")).toBe(false)
  })

  it("runs Got it on Enter", async () => {
    await render(PLAIN)
    press("Enter")
    expect(onClose).toHaveBeenCalledTimes(1)
  })
})

describe("a clip", () => {
  it("plays and pauses from its button", async () => {
    const play = vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue()
    const pause = vi.spyOn(HTMLMediaElement.prototype, "pause").mockImplementation(() => {})
    await render([
      {
        id: "v",
        title: "Clip",
        description: "A clip",
        media: { kind: "video", src: "/v.mp4", poster: "/v.webp", alt: "A clip" },
      },
    ])
    const video = dialog().querySelector("video")!
    expect(video.getAttribute("poster")).toBe("/v.webp")

    await click(button("WhatsNewPlay"))
    expect(play).toHaveBeenCalled()
    await act(async () => {
      video.dispatchEvent(new Event("play"))
    })
    Object.defineProperty(video, "paused", { value: false, configurable: true })
    await click(button("WhatsNewPause"))
    expect(pause).toHaveBeenCalled()
    play.mockRestore()
    pause.mockRestore()
  })
})
