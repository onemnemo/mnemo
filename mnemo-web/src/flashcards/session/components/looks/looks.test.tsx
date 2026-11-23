// @vitest-environment jsdom

/**
 * Mounts every study card look over the same cards. Layout needs a browser, so these pin what
 * jsdom can see: what each look renders before and after the reveal, how a cloze fills in place,
 * how Test takes its answer, and that the look switch and reduced motion are honoured.
 */

import { act, StrictMode } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import type { CardDto } from "@/api/types"

import { TestCard } from "../../../test/components/TestCard"
import { loadImages } from "../../../occlusion/image-test-helpers"
import { CARD_LOOK_EVENT, CARD_LOOK_KEY, type CardLook } from "../../card-look"
import { CardSurface } from "../CardSurface"

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

vi.mock("@/i18n/useT", () => ({
  useT: () => (_ns: string, key: string) => key,
}))

vi.mock("@/settings/store", () => ({
  useSettingValue: (_key: string, fallback: string) => fallback,
}))

vi.mock("@/components/icon/AppIcon", () => ({
  AppIcon: ({ name }: { name: string }) => <span data-icon={name} />,
}))

vi.mock("../../../editor/assets", () => ({
  cardAssetUrl: () => "blob:study-image",
  useImageFailure: () => ({ failed: false, onError: () => {} }),
}))

const LOOKS: CardLook[] = ["slab", "page"]

const base: CardDto = {
  id: "card-1",
  deckId: "deck-1",
  type: "classic",
  front: "Mitochondrion",
  back: "Makes ATP.\n\nHas its own DNA.",
  tags: [],
  state: "active",
  isFlagged: false,
  attachments: [],
  createdAt: "2026-01-01T00:00:00Z",
  updatedAt: "2026-01-01T00:00:00Z",
}

const cloze: CardDto = {
  ...base,
  id: "card-2",
  type: "cloze",
  front: "The capital of Japan is […]",
  back: "The capital of Japan is {{c1::Tokyo}}\n\nIt moved there in 1868.",
}

const bareCloze: CardDto = { ...cloze, id: "card-3", back: "The capital of Japan is {{c1::Tokyo}}" }

const illustrated: CardDto = {
  ...base,
  id: "card-4",
  front:
    "A patient presents with sudden chest pain radiating to the left arm and shortness of breath, with ST elevation in leads II, III and aVF. Which artery is occluded?",
  attachments: [{ id: "a1", side: "front", displayName: "ECG", sizeBytes: 1, caption: "Lead II", assetId: "asset-1" }],
}

const occluded: CardDto = {
  ...base,
  id: "card-5",
  type: "occlusion",
  front: "Label the structure",
  back: "Golgi",
  occlusion: {
    mode: "hideAll",
    askedIds: ["a"],
    back: "It ships proteins.",
    imageAssetId: "asset-1",
    masks: [{ id: "a", shape: "rect", x: 0.1, y: 0.2, w: 0.2, h: 0.1, points: null, label: null, group: null, order: 0 }],
  },
}

let host: HTMLDivElement
let root: Root

beforeEach(() => {
  localStorage.setItem(CARD_LOOK_KEY, "page")
  host = document.createElement("div")
  document.body.append(host)
  root = createRoot(host)
})

afterEach(() => {
  act(() => root.unmount())
  Reflect.deleteProperty(Element.prototype, "scrollIntoView")
  vi.unstubAllGlobals()
  host.remove()
  localStorage.removeItem(CARD_LOOK_KEY)
  document.documentElement.removeAttribute("data-motion")
  vi.restoreAllMocks()
})

function chooseLook(look: string) {
  localStorage.setItem(CARD_LOOK_KEY, look)
  window.dispatchEvent(new Event(CARD_LOOK_EVENT))
}

interface Spies {
  onReveal: () => void
  onEdit: () => void
  onFlag: () => void
}

function review(card: CardDto, revealed: boolean, spies: Partial<Spies> = {}) {
  const bound = { onReveal: vi.fn(), onEdit: vi.fn(), onFlag: vi.fn(), ...spies }
  act(() =>
    root.render(
      <StrictMode>
        <CardSurface card={card} revealed={revealed} canUndo={false} onUndo={() => {}} {...bound} />
      </StrictMode>,
    ),
  )
  loadImages(host)
  return bound
}

function test(card: CardDto, revealed: boolean, answer = "", spies: Partial<Spies> & { onAnswerChange?: (t: string) => void } = {}) {
  const bound = { onReveal: vi.fn(), onEdit: vi.fn(), onFlag: vi.fn(), onAnswerChange: vi.fn(), ...spies }
  act(() =>
    root.render(
      <StrictMode>
        <TestCard card={card} answer={answer} revealed={revealed} canUndo={false} onUndo={() => {}} {...bound} />
      </StrictMode>,
    ),
  )
  loadImages(host)
  return bound
}

const text = () => host.textContent ?? ""
const prompt = () => host.querySelector<HTMLElement>(".sc-prompt")

describe.each(LOOKS)("the %s look", (look) => {
  beforeEach(() => chooseLook(look))

  it("is the look that draws the card", () => {
    review(base, false)
    expect(host.querySelector(`.sc-${look}`)).not.toBeNull()
  })

  it("draws only the current card as the session moves on", () => {
    const cards = [base, { ...base, id: "card-a", front: "Ribosome" }, { ...base, id: "card-b", front: "Lysosome" }]
    for (const card of cards) {
      review(card, false)
      review(card, true)
    }
    review({ ...base, id: "card-c", front: "Golgi body" }, false)

    expect(host.querySelectorAll(".sc-prompt")).toHaveLength(1)
    expect(text()).toContain("Golgi body")
    expect(text()).not.toContain("Lysosome")
  })

  it("shows the prompt, the corner actions and no answer before the reveal", () => {
    review(base, false)

    expect(text()).toContain("Mitochondrion")
    expect(text()).not.toContain("Makes ATP")
    expect(host.querySelector("[data-card-actions]")).not.toBeNull()
    expect(prompt()?.getAttribute("data-size")).toBe("s")
  })

  it("shows the answer once revealed and keeps the prompt where it is", () => {
    review(base, false)
    const before = prompt()
    review(base, true)

    expect(text()).toContain("Makes ATP.")
    expect(text()).toContain("Has its own DNA.")
    expect(prompt()).toBe(before)
  })

  it("reveals on a click and not on a corner action", () => {
    const { onReveal, onFlag } = review(base, false)

    act(() => prompt()!.click())
    expect(onReveal).toHaveBeenCalledTimes(1)

    act(() => host.querySelector<HTMLButtonElement>('button[aria-label="StudyFlag"]')!.click())
    expect(onFlag).toHaveBeenCalledTimes(1)
    expect(onReveal).toHaveBeenCalledTimes(1)
  })

  it("does not reveal when text is being selected", () => {
    const { onReveal } = review(base, false)
    vi.spyOn(window, "getSelection").mockReturnValue({ toString: () => "Mito" } as Selection)

    act(() => prompt()!.click())
    expect(onReveal).not.toHaveBeenCalled()
  })

  it("draws a cloze blank on the front and fills it in place when revealed", () => {
    review(cloze, false)
    const blank = host.querySelector('[role="img"].cloze-blank')
    expect(blank?.getAttribute("aria-label")).toBe("StudyClozeBlank")
    expect(text()).not.toContain("Tokyo")

    review(cloze, true)
    expect(host.querySelector(".cloze-blank")).toBeNull()
    expect(prompt()?.hasAttribute("data-cloze")).toBe(true)
    expect(prompt()?.querySelector("strong")?.textContent).toBe("Tokyo")
    expect(text().split("The capital of Japan is").length - 1).toBe(1)
    expect(text()).toContain("It moved there in 1868.")
  })

  it("renders no answer block for a cloze card with no extra", () => {
    review(bareCloze, true)

    expect(text()).toContain("Tokyo")
    expect(text()).not.toContain("StudyCardExtraLabel")
    expect(host.querySelector(".sc-answer")).toBeNull()
  })

  it("draws a front image and holds a short prompt at the medium step", () => {
    review({ ...illustrated, front: "Lead II" }, false)

    expect(host.querySelector('img[alt="ECG"]')).not.toBeNull()
    expect(prompt()?.getAttribute("data-size")).toBe("m")
  })

  it("keeps a long prompt with an image at the long step and reveals under it", () => {
    review(illustrated, true)

    expect(host.querySelector('img[alt="ECG"]')).not.toBeNull()
    expect(prompt()?.getAttribute("data-size")).toBe("l")
    expect(text()).toContain("Lead II")
  })

  it("draws an occlusion card in the look's surface with the question at the medium step", () => {
    review(occluded, false)

    expect(host.querySelector(`.sc-${look}`)).not.toBeNull()
    expect(host.querySelector('[data-testid="occlusion-stage"]')).not.toBeNull()
    expect(prompt()?.getAttribute("data-size")).toBe("m")
    review(occluded, true)
    expect(text()).toContain("It ships proteins.")
  })

  it("takes a typed answer in Test, reveals on Enter and not on Shift+Enter or a click", () => {
    const { onAnswerChange, onReveal } = test(base, false)
    const field = host.querySelector<HTMLTextAreaElement>("textarea")!
    expect(field).not.toBeNull()
    expect(text()).toContain("TestYourAnswerLabel")
    expect(text()).not.toContain("Makes ATP")

    act(() => {
      const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!
      setter.call(field, "ATP")
      field.dispatchEvent(new Event("input", { bubbles: true }))
    })
    expect(onAnswerChange).toHaveBeenCalledWith("ATP")

    act(() => field.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", shiftKey: true, bubbles: true, cancelable: true })))
    act(() => prompt()!.click())
    expect(onReveal).not.toHaveBeenCalled()

    act(() => field.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true })))
    expect(onReveal).toHaveBeenCalledTimes(1)
  })

  it("shows what was typed above the correct answer once Test is revealed", () => {
    test(base, true, "It makes ATP")

    expect(host.querySelector("textarea")).toBeNull()
    expect(text()).toContain("It makes ATP")
    expect(text()).toContain("TestCorrectAnswerLabel")
    expect(text()).toContain("Makes ATP.")
  })

  it("says so when the Test answer was left blank", () => {
    test(base, true, "")

    expect(text()).toContain("TestAnswerBlank")
  })

  it("keeps the whole sentence as the Test answer for a cloze card", () => {
    test(cloze, true, "Tokyo")

    expect(text()).toContain("TestCorrectAnswerLabel")
    expect(text()).toContain("The capital of Japan is")
    expect(text()).toContain("It moved there in 1868.")
  })

  it("names the answer box for a screen reader", () => {
    test(base, false)

    expect(host.querySelector("textarea")?.getAttribute("aria-label")).toBe("TestYourAnswerLabel")
  })

  it("does not reveal on Enter while an input method is composing", () => {
    const { onReveal } = test(base, false)
    const field = host.querySelector<HTMLTextAreaElement>("textarea")!

    act(() => field.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", isComposing: true, bubbles: true, cancelable: true })))
    act(() => field.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", keyCode: 229, bubbles: true, cancelable: true })))
    expect(onReveal).not.toHaveBeenCalled()
  })

  it("gives the answer box the same minimum height whatever the browser", () => {
    test(base, false)

    expect(host.querySelector<HTMLTextAreaElement>("textarea")!.style.minHeight).toMatch(/lh\)$/)
  })

  it("draws an occlusion card in Test and keeps the hidden answer in the layout so the image box holds still", () => {
    test(occluded, false)

    expect(host.querySelector('[data-testid="occlusion-stage"]')).not.toBeNull()
    expect(host.querySelector("textarea")).not.toBeNull()
    expect(host.querySelector("[aria-hidden='true'].invisible")?.textContent).toContain("Golgi")
  })
})

describe("an occlusion card in the page look at a compact height", () => {
  it("frames the image alone and not the answer beside it", () => {
    vi.stubGlobal("matchMedia", () => ({ matches: true, addEventListener: () => {}, removeEventListener: () => {} }))
    chooseLook("page")
    review(occluded, true)

    const frame = host.querySelector('[data-testid="occlusion-stage"]')!.closest(".overflow-hidden")!
    expect(frame.textContent).not.toContain("It ships proteins.")
    expect(host.textContent).toContain("It ships proteins.")
  })
})

describe("the slab well", () => {
  beforeEach(() => chooseLook("slab"))

  const well = () => host.querySelector<HTMLElement>(".sc-well")!

  it("does not stay unclipped when the same card comes back unrevealed", () => {
    review(base, false)
    review(base, true)
    act(() => well().dispatchEvent(new Event("transitionend", { bubbles: true })))
    expect(well().getAttribute("data-free")).toBe("true")

    review(base, false)
    expect(well().getAttribute("data-open")).toBe("false")
    expect(well().getAttribute("data-free")).toBe("false")
  })

  it("is unclipped at once when motion is reduced, since no transition ends", () => {
    document.documentElement.setAttribute("data-motion", "reduced")
    review(base, false)
    review(base, true)

    expect(well().getAttribute("data-free")).toBe("true")
  })
})

describe("the page look", () => {
  beforeEach(() => chooseLook("page"))

  it("centres a short text-only front a step larger", () => {
    review(base, false)

    expect(prompt()?.classList.contains("sc-centered")).toBe(true)
  })

  it("leaves a longer front and an image front where they were", () => {
    review({ ...base, front: "What does the mitochondrion do inside a living cell" }, false)
    expect(prompt()?.classList.contains("sc-centered")).toBe(false)

    review({ ...illustrated, front: "Lead II" }, false)
    expect(prompt()?.classList.contains("sc-centered")).toBe(false)
  })

  it("separates the answer from the image with a hairline", () => {
    review(illustrated, true)

    const answer = host.querySelector(".sc-answer")!.parentElement!.parentElement!
    expect(answer.className).toContain("border-t")
  })

  it("draws no divider for a card without an image", () => {
    review(base, true)

    const answer = host.querySelector(".sc-answer")!.parentElement!.parentElement!
    expect(answer.className).not.toContain("border-t")
  })
})

describe("the slab look", () => {
  beforeEach(() => chooseLook("slab"))

  it("carries the dark classes that open the answer under a hairline instead of an inset box", () => {
    review(base, true)

    const box = host.querySelector(".sc-answer")!.closest(".sc-well-fade")!.parentElement!
    expect(box.className).toContain("dark:border-t")
    expect(box.className).toContain("dark:bg-transparent")
  })
})

describe("the look switch", () => {
  it("follows the stored look and falls back to the slab for an unknown or retired one", () => {
    chooseLook("page")
    review(base, false)
    expect(host.querySelector(".sc-page")).not.toBeNull()

    act(() => chooseLook("index"))
    expect(host.querySelector(".sc-slab")).not.toBeNull()

    act(() => chooseLook("nonsense"))
    expect(host.querySelector(".sc-slab")).not.toBeNull()
  })
})

describe("a column narrower than a panel", () => {
  beforeEach(() => {
    Object.defineProperty(HTMLElement.prototype, "clientWidth", { configurable: true, get: () => 480 })
  })

  afterEach(() => {
    Reflect.deleteProperty(HTMLElement.prototype, "clientWidth")
  })

  it("sizes the page look one step down", () => {
    chooseLook("page")
    review(base, false)

    expect(prompt()?.getAttribute("data-size")).toBe("m")
  })
})

describe("reveal motion", () => {
  function scrollSpy() {
    const spy = vi.fn()
    Element.prototype.scrollIntoView = spy
    return spy
  }

  it("scrolls a revealed answer into view smoothly", () => {
    const spy = scrollSpy()
    review(base, false)
    review(base, true)

    expect(spy).toHaveBeenCalledWith({ block: "nearest", behavior: "smooth" })
  })

  it("scrolls instantly when motion is reduced", () => {
    const spy = scrollSpy()
    document.documentElement.setAttribute("data-motion", "reduced")
    review(base, false)
    review(base, true)

    expect(spy).toHaveBeenCalledWith({ block: "nearest", behavior: "auto" })
  })

  it("ignores the system preference when motion is set to full", () => {
    const spy = scrollSpy()
    vi.stubGlobal("matchMedia", () => ({ matches: true }))
    document.documentElement.setAttribute("data-motion", "full")
    review(base, false)
    review(base, true)

    expect(spy).toHaveBeenCalledWith({ block: "nearest", behavior: "smooth" })
  })
})
