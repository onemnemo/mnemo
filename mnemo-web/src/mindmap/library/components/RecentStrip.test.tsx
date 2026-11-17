// @vitest-environment jsdom

import { act } from "react"
import { createRoot } from "react-dom/client"
import { describe, expect, it, vi } from "vitest"

import { MODULE_HOME_SECTION_LABEL } from "@/components/module-home/ModuleHomeToolbar"

import type { LibraryActions } from "../useLibraryActions"
import { RecentStrip } from "./RecentStrip"

vi.mock("@/i18n/useT", () => ({ useT: () => (_ns: string, key: string) => key }))
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

describe("RecentStrip", () => {
  it("names the strip in the toolbar's section label style", () => {
    const container = document.createElement("div")
    document.body.appendChild(container)
    const root = createRoot(container)
    act(() =>
      root.render(
        <RecentStrip
          maps={[]}
          folderNames={new Map()}
          templates={[]}
          defaultTemplateId=""
          actions={{} as LibraryActions}
          onOpen={() => {}}
        />,
      ),
    )
    expect(container.querySelector("h2")?.className).toBe(MODULE_HOME_SECTION_LABEL)
    act(() => root.unmount())
    container.remove()
  })
})
