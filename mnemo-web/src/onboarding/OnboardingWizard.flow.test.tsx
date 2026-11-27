// @vitest-environment jsdom

import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { act, StrictMode } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from "vitest"

import { useKeybindStore } from "@/keybinds/store"
import type { Keybind } from "@/keybinds/types"
import { useSettingsStore } from "@/settings/store"
import { useThemeStore } from "@/stores/theme"
import type { SettingValue } from "@/settings/types"
import { useDialogStore } from "@/stores/dialog"

import { typeInto } from "@/test/type-into"
import { OnboardingWizard } from "./OnboardingWizard"

vi.mock("@/i18n/useT", () => ({
  useT: () => (_ns: string, key: string, params?: Record<string, string | number>) =>
    params ? `${key}:${Object.values(params).join(",")}` : key,
}))

const putTheme = vi.hoisted(() => vi.fn((_theme: string) => Promise.resolve()))
vi.mock("@/api/settings", async (original) => ({ ...(await original<object>()), putTheme }))

vi.mock("@/i18n/api", () => ({
  fetchLanguages: () => Promise.resolve([{ code: "en", nativeName: "English" }]),
}))

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let container: HTMLElement
let root: Root
let setValue: Mock<(key: string, value: SettingValue) => Promise<void>>

beforeEach(() => {
  container = document.createElement("div")
  document.body.appendChild(container)
  root = createRoot(container)
  setValue = vi.fn((_key: string, _value: SettingValue) => Promise.resolve())
  useSettingsStore.setState({ values: {}, secrets: {}, loaded: true, failed: false, setValue })
  useDialogStore.setState({ queue: [] })
  act(() =>
    root.render(
      <StrictMode>
        <QueryClientProvider client={new QueryClient()}>
          <OnboardingWizard />
        </QueryClientProvider>
      </StrictMode>,
    ),
  )
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

function button(label: string): HTMLButtonElement {
  const found = [...container.querySelectorAll("button")].find((b) => b.textContent?.includes(label))
  expect(found, `no button labelled ${label}`).not.toBeUndefined()
  return found as HTMLButtonElement
}

function heading(): string {
  return container.querySelector("h1")?.textContent ?? ""
}

async function click(el: HTMLElement) {
  await act(async () => {
    el.dispatchEvent(new MouseEvent("click", { bubbles: true }))
  })
}

async function toStep(target: "you" | "look" | "done") {
  await click(button("WelcomeSetUp"))
  for (const next of ["look", "done"] as const) {
    if (target === "you") return
    await click(button("Continue"))
    if (target === next) return
  }
}

function completions(): unknown[][] {
  return setValue.mock.calls.filter(([key]) => key === "Onboarding.Completed")
}

describe("each step renders", () => {
  it("welcome", () => {
    expect(heading()).toBe("WelcomeTitle")
    expect(button("WelcomeSetUp")).toBeTruthy()
    expect(button("Skip")).toBeTruthy()
    expect(container.textContent).toContain("WelcomeLead")
    expect(container.textContent).not.toContain("WelcomeNote")
    expect(container.querySelector("footer")).toBeNull()
  })

  it("you", async () => {
    await toStep("you")
    expect(heading()).toBe("NameTitle")
    expect(container.querySelector("#onboarding-name")).not.toBeNull()
  })

  it("look", async () => {
    await toStep("look")
    expect(heading()).toBe("LookTitle")
  })

  it("done", async () => {
    await toStep("done")
    expect(heading()).toBe("DoneTitle")
    expect(button("DoneStart")).toBeTruthy()
    expect(container.querySelector("footer")).toBeNull()
  })
})

describe("keyboard flow", () => {
  it("continues from the name field on Enter", async () => {
    await toStep("you")
    const field = container.querySelector<HTMLInputElement>("#onboarding-name")!
    expect(document.activeElement).toBe(field)

    await act(async () => {
      field.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }))
    })

    expect(heading()).toBe("LookTitle")
  })

  it("moves one step with Back and Continue", async () => {
    await toStep("you")
    await click(button("Continue"))
    expect(heading()).toBe("LookTitle")
    await click(button("Back"))
    expect(heading()).toBe("NameTitle")
    await click(button("Back"))
    expect(heading()).toBe("WelcomeTitle")
  })

  it("records completion once from Skip setup", async () => {
    await click(button("Skip"))
    expect(completions()).toEqual([["Onboarding.Completed", true]])
  })

  it("records completion once from Start using Mnemo", async () => {
    await toStep("done")
    await click(button("DoneStart"))
    expect(completions()).toEqual([["Onboarding.Completed", true]])
  })
})

describe("leaving", () => {
  it("records completion once on a double click while the write is pending", async () => {
    setValue.mockImplementation(() => new Promise(() => {}))
    await toStep("done")
    const start = button("DoneStart")
    await click(start)
    await click(start)
    expect(completions()).toHaveLength(1)
    expect(start.disabled).toBe(true)
  })

  it("records completion once when two clicks land before a re-render", async () => {
    setValue.mockImplementation(() => new Promise(() => {}))
    await toStep("done")
    const start = button("DoneStart")
    await act(async () => {
      start.click()
      start.click()
    })
    expect(completions()).toHaveLength(1)
  })

  it("disables Set up Mnemo and Skip setup while leaving", async () => {
    setValue.mockImplementation(() => new Promise(() => {}))
    await click(button("Skip"))
    expect(button("Skip").disabled).toBe(true)
    expect(button("WelcomeSetUp").disabled).toBe(true)
    expect(container.querySelector<HTMLButtonElement>('button[aria-label^="LangLabel"]')!.disabled).toBe(true)
  })
})

describe("step changes", () => {
  it("leaves focus alone on first mount", () => {
    expect(document.activeElement).toBe(document.body)
    expect(container.querySelector('[role="status"]')?.textContent).toBe("")
  })

  it("moves focus to the new heading", async () => {
    await toStep("look")
    expect(document.activeElement).toBe(container.querySelector("h1"))
    await click(button("Continue"))
    expect(document.activeElement).toBe(container.querySelector("h1"))
    expect(heading()).toBe("DoneTitle")
  })

  it("announces the name step heading while the field keeps focus", async () => {
    await toStep("you")
    expect(document.activeElement).toBe(container.querySelector("#onboarding-name"))
    expect(container.querySelector('[role="status"]')?.textContent).toBe("NameTitle")
  })
})

describe("the title bar", () => {
  it("takes the frame tone on every step", async () => {
    expect(container.querySelector("header")?.className).toContain("bg-frame")
    await toStep("look")
    expect(container.querySelector("header")?.className).toContain("bg-frame")
  })
})

describe("progress bar", () => {
  it("is absent on the bookends", async () => {
    expect(container.querySelector('[role="progressbar"]')).toBeNull()
    await toStep("done")
    expect(container.querySelector('[role="progressbar"]')).toBeNull()
  })

  it("has one segment per question and follows the current one", async () => {
    await toStep("you")
    const bar = () => container.querySelector('[role="progressbar"]')!
    expect(bar().children).toHaveLength(2)
    expect(bar().getAttribute("aria-valuenow")).toBe("1")
    expect(bar().getAttribute("aria-valuemax")).toBe("2")
    await click(button("Continue"))
    expect(bar().getAttribute("aria-valuenow")).toBe("2")
    expect(bar().getAttribute("aria-label")).toBe("WelcomeSetUp")
  })

  it("is not clickable", async () => {
    await toStep("look")
    expect(container.querySelectorAll('[role="progressbar"] button')).toHaveLength(0)
  })
})

describe("question pages", () => {
  it("have Back and Continue under the content and no footer or header Skip", async () => {
    await toStep("you")
    expect(container.querySelector("footer")).toBeNull()
    expect(container.querySelector("header")?.textContent).not.toContain("Skip")
    expect(container.querySelector("main")?.textContent).toContain("Back")
    expect(container.querySelector("main")?.textContent).toContain("Continue")
  })
})

describe("the look", () => {
  it("offers Light, Dark and Match system with no subtitles", async () => {
    await toStep("look")
    const tiles = [...container.querySelectorAll<HTMLButtonElement>("button[aria-pressed]")].filter(
      (b) => !b.hasAttribute("data-accent"),
    )
    expect(tiles.map((b) => b.textContent)).toEqual(["ChoiceLight", "ChoiceDark", "ThemeSystem"])
    expect(container.textContent).not.toContain("Paper")
    expect(container.textContent).not.toContain("ThemeSystemNote")
    const labels = [...container.querySelectorAll("main div")].filter((node) => node.children.length === 0)
    expect(labels.some((node) => node.textContent === "Theme")).toBe(true)
  })

  it("applies a theme as it is picked and saves it", async () => {
    await toStep("look")
    await click(button("Dark"))
    expect(useThemeStore.getState().preference).toBe("dark")
    expect(document.documentElement.getAttribute("data-theme")).toBe("dark")
    expect(putTheme).toHaveBeenCalledWith("dark")
  })

  it("labels the accent row and writes the accent setting", async () => {
    await toStep("look")
    expect(container.textContent).toContain("AccentLabel")
    await click(container.querySelector<HTMLButtonElement>('button[data-accent="rose"]')!)
    expect(setValue).toHaveBeenCalledWith("Appearance.Accent", "rose")
  })
})

async function type(value: string) {
  const field = container.querySelector<HTMLInputElement>("#onboarding-name")!
  await act(async () => {
    typeInto(field, value)
  })
}

function bind(actionId: string, chord: string): Keybind {
  return {
    actionId,
    namespace: "global",
    scope: "Global",
    enabled: true,
    allowedDuringTextCapture: true,
    toggleOnRepeat: false,
    bindings: [{ kind: "Chord", chord }],
    isOverridden: false,
  }
}

describe("the done screen", () => {
  beforeEach(() => {
    useKeybindStore
      .getState()
      .setKeybinds([bind("global.search", "Primary+K"), bind("tabs.new", "Primary+T"), bind("global.commands", "Primary+Shift+P")])
  })

  afterEach(() => useKeybindStore.getState().setKeybinds([]))

  it("greets a typed name", async () => {
    await toStep("you")
    await type("Ada")
    await click(button("Continue"))
    await click(button("Continue"))
    expect(heading()).toBe("DoneTitleNamed:Ada")
  })

  it("has the plain title when no name was given", async () => {
    await toStep("done")
    expect(heading()).toBe("DoneTitle")
  })

  it("has no badge or icon", async () => {
    await toStep("done")
    expect(container.querySelector("main svg")).toBeNull()
  })

  it("lists the shortcuts the registry binds, as keycaps", async () => {
    await toStep("done")
    expect(container.textContent).toContain("KeysTitle")
    const rows = [...container.querySelectorAll("main .bg-frame")]
    expect(rows.map((row) => row.textContent)).toEqual(["CtrlKglobal.search", "CtrlTtabs.new", "CtrlShiftPglobal.commands"])
    expect(container.querySelectorAll("main kbd")).toHaveLength(7)
  })

  it("leaves out a row whose action has no chord", async () => {
    useKeybindStore.getState().setKeybinds([bind("global.search", "Primary+K")])
    await toStep("done")
    expect(container.textContent).toContain("global.search")
    expect(container.textContent).not.toContain("tabs.new")
  })

  it("shows no list at all when nothing is bound", async () => {
    useKeybindStore.getState().setKeybinds([])
    await toStep("done")
    expect(container.textContent).not.toContain("KeysTitle")
  })
})

describe("the name", () => {
  it("has a hidden label and no lead line", async () => {
    await toStep("you")
    const label = container.querySelector<HTMLLabelElement>('label[for="onboarding-name"]')!
    expect(label.textContent).toBe("NameLabel")
    expect(label.className).toContain("sr-only")
    expect(container.querySelector("main p")).toBeNull()
  })

  it("keeps the colour and picture controls under the field", async () => {
    await toStep("you")
    const colours = container.querySelectorAll<HTMLButtonElement>('[role="group"] button[aria-pressed]')
    expect(colours.length).toBeGreaterThan(1)
    await click(colours[1]!)
    expect(setValue.mock.calls.some(([key]) => key === "User.ProfileColour")).toBe(true)
    expect(button("ProfilePictureAdd")).toBeTruthy()
  })

  it("is written once when Continue leaves the step", async () => {
    await toStep("you")
    await type("  Ada ")
    await click(button("Continue"))
    expect(setValue.mock.calls.filter(([key]) => key === "User.DisplayName")).toEqual([["User.DisplayName", "Ada"]])
    expect(heading()).toBe("LookTitle")
  })

  it("is written when Back leaves the step", async () => {
    await toStep("you")
    await type("Ada")
    await click(button("Back"))
    expect(setValue).toHaveBeenCalledWith("User.DisplayName", "Ada")
  })

  it("is not written when nothing was typed", async () => {
    await toStep("you")
    await click(button("Continue"))
    expect(setValue.mock.calls.filter(([key]) => key === "User.DisplayName")).toHaveLength(0)
  })
})

describe("after a failed exit", () => {
  it("puts focus on the heading when it was dropped", async () => {
    let finish: () => void = () => {}
    setValue.mockImplementation(() => new Promise<void>((resolve) => (finish = resolve)))
    await toStep("done")
    await click(button("DoneStart"))
    ;(document.activeElement as HTMLElement).blur()
    expect(document.activeElement).toBe(document.body)
    await act(async () => finish())
    expect(document.activeElement).toBe(container.querySelector("h1"))
  })
})
