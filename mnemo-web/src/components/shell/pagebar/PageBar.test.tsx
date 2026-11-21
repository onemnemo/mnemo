// @vitest-environment jsdom

/** The page bar draws the trail and gives a mounted page somewhere to put its meta and actions. */

import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { PageBar } from "./PageBar"
import { PageBarSlot } from "./page-bar-slots"

vi.mock("@/app/RouteLink", () => ({
  RouteLink: ({ children }: { children: React.ReactNode }) => <a>{children}</a>,
}))
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let container: HTMLElement
let root: Root

beforeEach(() => {
  container = document.createElement("div")
  document.body.appendChild(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

const crumbs = [
  { label: "Notes", href: "notes" },
  { label: "Anatomy" },
]

describe("PageBar", () => {
  it("shows the trail alone when no page publishes anything", () => {
    act(() => root.render(<PageBar crumbs={crumbs} />))
    expect(container.querySelector("nav")?.textContent).toBe("NotesAnatomy")
    expect((container.firstElementChild as HTMLElement).style.height).toBe("44px")
  })

  it("draws a page's meta before its actions", () => {
    act(() =>
      root.render(
        <>
          <PageBar crumbs={crumbs} />
          <PageBarSlot slot="meta"><span>meta</span></PageBarSlot>
          <PageBarSlot slot="actions"><button type="button">menu</button></PageBarSlot>
        </>,
      ),
    )
    const bar = container.firstElementChild as HTMLElement
    const text = [...bar.children].map((child) => child.textContent)
    expect(text).toEqual(["NotesAnatomy", "meta", "menu"])
  })

  it("empties the slots when the page unmounts", () => {
    act(() =>
      root.render(
        <>
          <PageBar crumbs={crumbs} />
          <PageBarSlot slot="meta"><span>meta</span></PageBarSlot>
        </>,
      ),
    )
    act(() => root.render(<PageBar crumbs={crumbs} />))
    expect(container.textContent).not.toContain("meta")
  })
})
