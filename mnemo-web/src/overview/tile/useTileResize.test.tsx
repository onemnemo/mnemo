// @vitest-environment jsdom

import { act, useState } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import type { WidgetSizeDto } from "@/api/types"

import { ROW_HEIGHT } from "../layout/metrics"
import { useTileResize, type ResizePreview } from "./useTileResize"

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const SIZES: WidgetSizeDto[] = [
  { columns: 1, rows: 1 },
  { columns: 2, rows: 1 },
  { columns: 1, rows: 2 },
  { columns: 2, rows: 2 },
]

let container: HTMLElement
let root: Root
let current: WidgetSizeDto
let pageEscapes: number
let commits: string[]
let preview: ResizePreview | null
let allowed: WidgetSizeDto[]

function Harness() {
  const [size, setSize] = useState<WidgetSizeDto>({ columns: 1, rows: 1 })
  current = size
  preview = null
  const { handleProps, preview: live } = useTileResize({
    instanceId: "a",
    size,
    sizes: allowed,
    columnCount: 4,
    onResize: (_id, next) => {
      setSize(next)
      commits.push(`${next.columns}x${next.rows}`)
    },
  })
  preview = live
  return (
    <div data-board="">
      <div data-tile="">
        <button type="button" data-handle="" {...handleProps} />
      </div>
    </div>
  )
}

const handle = () => container.querySelector<HTMLElement>("[data-handle]") as HTMLElement

function pointer(type: string, clientX: number, clientY: number) {
  act(() => {
    handle().dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, clientX, clientY }))
  })
}

function press(key: string, altKey = false) {
  act(() => {
    handle().dispatchEvent(new KeyboardEvent("keydown", { key, altKey, bubbles: true, cancelable: true }))
  })
}

beforeEach(() => {
  pageEscapes = 0
  commits = []
  allowed = SIZES
  // A 906px board of four 216px columns, and a 1x1 tile at the start of the gesture.
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(906)
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({ left: 0, top: 0, width: 216, height: ROW_HEIGHT } as DOMRect)
  container = document.createElement("div")
  document.body.appendChild(container)
  root = createRoot(container)
  act(() => root.render(<Harness />))
  window.addEventListener("keydown", countEscape)
})

function countEscape(event: KeyboardEvent) {
  if (event.key === "Escape") pageEscapes++
}

afterEach(() => {
  window.removeEventListener("keydown", countEscape)
  act(() => root.unmount())
  container.remove()
  vi.restoreAllMocks()
})

describe("useTileResize", () => {
  it("lets the tile follow the pointer and changes the size only on release", () => {
    pointer("pointerdown", 0, 0)
    pointer("pointermove", 100, 40)
    expect(preview).toMatchObject({ width: 316, height: ROW_HEIGHT + 40 })
    expect(current).toEqual({ columns: 1, rows: 1 })

    pointer("pointermove", 230, 4)
    expect(preview?.picked).toEqual({ columns: 2, rows: 1 })
    expect(current).toEqual({ columns: 1, rows: 1 })

    pointer("pointermove", 230, 180)
    expect(preview?.picked).toEqual({ columns: 2, rows: 2 })

    pointer("pointermove", 4, 180)
    expect(preview?.picked).toEqual({ columns: 1, rows: 2 })

    pointer("pointerup", 4, 180)
    expect(current).toEqual({ columns: 1, rows: 2 })
    expect(preview).toBeNull()
  })

  it("picks a wider size for a drag to the side and a taller one for a drag down", () => {
    pointer("pointerdown", 0, 0)
    pointer("pointermove", 230, 0)
    expect(preview?.picked).toEqual({ columns: 2, rows: 1 })
    pointer("pointermove", 0, 190)
    expect(preview?.picked).toEqual({ columns: 1, rows: 2 })
  })

  it("clamps the box to the largest allowed size", () => {
    pointer("pointerdown", 0, 0)
    pointer("pointermove", 900, 900)

    expect(preview).toMatchObject({ width: 446, height: 2 * ROW_HEIGHT + 14 })
    expect(preview?.picked).toEqual({ columns: 2, rows: 2 })
  })

  it("draws one outline per allowed size from the tile's top left and marks the pick", () => {
    pointer("pointerdown", 0, 0)
    pointer("pointermove", 230, 4)

    expect(preview?.guides.map((g) => `${g.size.columns}x${g.size.rows}`)).toEqual(["1x1", "2x1", "1x2", "2x2"])
    expect(preview?.guides.filter((g) => g.picked).map((g) => `${g.size.columns}x${g.size.rows}`)).toEqual(["2x1"])
    expect(preview?.guides.every((g) => g.x === 0)).toBe(true)
  })

  it("draws no outline for a size the widget does not allow", () => {
    allowed = [SIZES[0], SIZES[1]]
    act(() => root.render(<Harness />))
    pointer("pointerdown", 0, 0)
    pointer("pointermove", 230, 180)

    expect(preview?.guides.map((g) => `${g.size.columns}x${g.size.rows}`)).toEqual(["1x1", "2x1"])
    expect(preview?.picked).toEqual({ columns: 2, rows: 1 })
  })

  it("puts nothing back on Escape and does not let the page see the key", () => {
    pointer("pointerdown", 0, 0)
    pointer("pointermove", 230, 180)

    press("Escape")

    expect(current).toEqual({ columns: 1, rows: 1 })
    expect(preview).toBeNull()
    expect(pageEscapes).toBe(0)

    // The gesture is over, so a later move or release changes nothing and Escape belongs to the page.
    pointer("pointermove", 230, 4)
    pointer("pointerup", 230, 4)
    expect(current).toEqual({ columns: 1, rows: 1 })
    act(() => {
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }))
    })
    expect(pageEscapes).toBe(1)
    expect(commits).toEqual([])
  })

  it("changes nothing when the pointer is cancelled", () => {
    pointer("pointerdown", 0, 0)
    pointer("pointermove", 230, 4)
    pointer("pointercancel", 230, 4)

    expect(current).toEqual({ columns: 1, rows: 1 })
    expect(preview).toBeNull()
  })

  it("ignores moves that were not preceded by a press", () => {
    pointer("pointermove", 230, 180)
    expect(current).toEqual({ columns: 1, rows: 1 })
  })

  it("commits once on release, not on every snap", () => {
    pointer("pointerdown", 0, 0)
    pointer("pointermove", 230, 4)
    pointer("pointermove", 230, 180)
    expect(commits).toEqual([])
    pointer("pointerup", 230, 180)
    expect(commits).toEqual(["2x2"])
  })

  it("ends the gesture when the pointer capture is lost, and lets other keys through", () => {
    pointer("pointerdown", 0, 0)
    pointer("pointermove", 230, 4)
    pointer("lostpointercapture", 230, 4)
    expect(current).toEqual({ columns: 2, rows: 1 })

    const other = new KeyboardEvent("keydown", { key: "a", bubbles: true, cancelable: true })
    act(() => {
      window.dispatchEvent(other)
    })
    expect(other.defaultPrevented).toBe(false)
  })

  it("lets keys other than Escape reach the page during a drag", () => {
    pointer("pointerdown", 0, 0)
    const other = new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true })
    act(() => {
      window.dispatchEvent(other)
    })
    expect(other.defaultPrevented).toBe(false)
  })

  it("leaves Alt and an arrow alone", () => {
    press("ArrowRight", true)
    expect(current).toEqual({ columns: 1, rows: 1 })
  })

  it("steps through the sizes with the arrow keys", () => {
    press("ArrowRight")
    expect(current).toEqual({ columns: 1, rows: 2 })
    press("ArrowRight")
    press("ArrowRight")
    expect(current).toEqual({ columns: 2, rows: 2 })
    press("ArrowLeft")
    expect(current).toEqual({ columns: 2, rows: 1 })
  })
})
