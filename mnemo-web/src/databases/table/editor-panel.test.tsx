// @vitest-environment jsdom

/** Where a panel laid over its cell opens. */

import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, describe, expect, it, vi } from "vitest"

import { PopoverContent } from "@/components/ui/popover"

import { EditorPanel } from "./EditorPanel"

const shown = vi.hoisted(() => ({ side: vi.fn() }))
vi.mock("@/components/ui/popover", () => ({
  Popover: ({ children }: { children: React.ReactNode }) => children,
  PopoverAnchor: () => null,
  PopoverContent: ({ side }: Parameters<typeof PopoverContent>[0]) => {
    shown.side(side)
    return null
  },
}))

let root: Root | null = null

afterEach(() => {
  act(() => root?.unmount())
  document.body.innerHTML = ""
  shown.side.mockClear()
})

function sideAt(top: number, height: number) {
  const cell = document.createElement("div")
  cell.id = "cell"
  cell.getBoundingClientRect = () => new DOMRect(0, top, 200, 38)
  const host = document.createElement("div")
  document.body.append(cell, host)
  root = createRoot(host)
  act(() => root!.render(<EditorPanel gridId="g" cellDomId="cell" onClose={() => undefined} cover height={height} label="Tags">{null}</EditorPanel>))
  return shown.side.mock.lastCall?.[0] as string
}

describe("a panel laid over its cell", () => {
  it.each([
    ["down where it fits", 100, 200, "bottom"],
    ["up near the bottom of the window", window.innerHeight - 40, 200, "top"],
    ["down when neither side fits and there is more room below", 100, 5000, "bottom"],
  ])("opens %s", (_, top, height, side) => {
    expect(sideAt(top, height)).toBe(side)
  })
})
