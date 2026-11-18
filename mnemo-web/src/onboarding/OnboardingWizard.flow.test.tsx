// @vitest-environment jsdom

import { QueryClient, QueryClientProvider } from "@tanstack/react-query"
import { act, StrictMode } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from "vitest"

import { useSettingsStore } from "@/settings/store"
import type { SettingValue } from "@/settings/types"
import { useDialogStore } from "@/stores/dialog"

import { OnboardingWizard } from "./OnboardingWizard"

vi.mock("@/i18n/useT", () => ({
  useT: () => (_ns: string, key: string) => key,
}))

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

async function toStep(target: "you" | "look" | "lang" | "done") {
  await click(button("WelcomeSetUp"))
  for (const next of ["look", "lang", "done"] as const) {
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
    expect(container.querySelector("footer")).toBeNull()
  })

  it("you", async () => {
    await toStep("you")
    expect(heading()).toBe("YouTitle")
    expect(container.querySelector("#onboarding-name")).not.toBeNull()
  })

  it("look", async () => {
    await toStep("look")
    expect(heading()).toBe("LookTitle")
  })

  it("lang", async () => {
    await toStep("lang")
    expect(heading()).toBe("LangTitle")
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
    await toStep("look")
    await click(button("Continue"))
    expect(heading()).toBe("LangTitle")
    await click(button("Back"))
    expect(heading()).toBe("LookTitle")
    await click(button("Back"))
    expect(heading()).toBe("YouTitle")
  })

  it("records completion once from Skip setup", async () => {
    await toStep("look")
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

  it("ignores Enter in the name field while leaving, so the name is written once", async () => {
    setValue.mockImplementation(() => new Promise(() => {}))
    await toStep("you")
    const field = container.querySelector<HTMLInputElement>("#onboarding-name")!
    await act(async () => {
      const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!
      set.call(field, "Ada")
      field.dispatchEvent(new Event("input", { bubbles: true }))
    })
    await click(button("Skip"))
    await act(async () => {
      field.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }))
    })
    expect(setValue.mock.calls.filter(([key]) => key === "User.DisplayName")).toHaveLength(1)
    expect(heading()).toBe("YouTitle")
  })

  it("disables Back, Continue and the dots while leaving", async () => {
    setValue.mockImplementation(() => new Promise(() => {}))
    await toStep("lang")
    await click(button("Skip"))
    expect(button("Back").disabled).toBe(true)
    expect(button("Continue").disabled).toBe(true)
    for (const dot of container.querySelectorAll<HTMLButtonElement>("footer button[aria-label]")) {
      expect(dot.disabled).toBe(true)
    }
  })
})
