// @vitest-environment jsdom

/** What a scroll must not do: draw the view again for every row passed under the pointer. */

import { act } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it } from "vitest"

import { RowMenuBody } from "./row-menu-body"
import { useRowHover } from "./use-row-hover"
import { windowRange, WINDOW_STEP } from "./use-window"

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

let host: HTMLElement
let root: Root | null = null

beforeEach(() => {
  host = document.createElement("div")
  document.body.appendChild(host)
})

afterEach(() => {
  act(() => root?.unmount())
  root = null
  host.remove()
})

function mount(node: React.ReactNode) {
  root = createRoot(host)
  act(() => root!.render(node))
}

const rowElement = (id: string) => host.querySelector<HTMLElement>(`[data-row-id="${id}"]`)!
const pointer = (element: Element, type: string, pointerType = "mouse") => {
  const event = new MouseEvent(type, { bubbles: true, cancelable: true })
  Object.defineProperty(event, "pointerType", { value: pointerType })
  act(() => {
    element.dispatchEvent(event)
  })
  return event
}

describe("windowRange", () => {
  it("holds the same range until a whole step of rows has passed", () => {
    const at = (rows: number) => windowRange(1000, 34 * rows, 340, 34)
    expect(at(100 + WINDOW_STEP - 1)).toEqual(at(100))
    expect(at(100 + WINDOW_STEP)).toEqual({ start: at(100).start + WINDOW_STEP, end: at(100).end + WINDOW_STEP })
  })

  it("keeps the overscan below the last row in view anywhere inside a step", () => {
    for (let hidden = 34 * 100; hidden < 34 * (100 + WINDOW_STEP); hidden += 17) {
      expect(windowRange(1000, hidden, 340, 34).end).toBeGreaterThanOrEqual(Math.ceil((hidden + 340) / 34) + 10)
    }
  })
})

describe("useRowHover", () => {
  let hovered: string | null = null
  let draws = 0
  let scroller: HTMLDivElement

  function Rows() {
    const hover = useRowHover(() => scroller)
    hovered = hover.hover
    draws++
    return (
      <div onPointerMove={hover.onMove}>
        {["a", "b"].map((id) => (
          <div key={id} data-row-id={id} onPointerOver={() => hover.onEnter(id)}>
            {id}
          </div>
        ))}
      </div>
    )
  }

  beforeEach(() => {
    scroller = document.createElement("div")
    draws = 0
  })

  const scroll = () =>
    act(() => {
      scroller.dispatchEvent(new Event("scroll"))
    })

  it("lets go of the row on a scroll and does not follow the rows that pass", () => {
    mount(<Rows />)
    pointer(rowElement("a"), "pointerover")
    expect(hovered).toBe("a")

    scroll()
    expect(hovered).toBeNull()
    const drawn = draws
    pointer(rowElement("b"), "pointerover")
    scroll()
    pointer(rowElement("a"), "pointerover")
    expect(hovered).toBeNull()
    expect(draws).toBe(drawn)
  })

  it("takes the row under the pointer once the pointer moves", () => {
    mount(<Rows />)
    scroll()
    pointer(rowElement("b"), "pointermove")
    expect(hovered).toBe("b")
    pointer(rowElement("a"), "pointerover")
    expect(hovered).toBe("a")
  })
})

describe("RowMenuBody", () => {
  let aimed: string[] = []
  let opened = 0
  let pressed = 0
  let outside = 0

  function Rows() {
    return (
      <div onContextMenu={() => outside++}>
        <RowMenuBody onRow={(id) => aimed.push(id)} onContextMenu={() => opened++} onPointerDown={() => pressed++}>
          <div data-row-id="a">
            <span>cell</span>
          </div>
          <div data-footer>footer</div>
        </RowMenuBody>
      </div>
    )
  }

  beforeEach(() => {
    aimed = []
    opened = 0
    pressed = 0
    outside = 0
  })

  it("aims the menu at the row it was asked for, from anywhere inside it", () => {
    mount(<Rows />)
    pointer(host.querySelector("span")!, "contextmenu")
    expect(aimed).toEqual(["a"])
    expect(opened).toBe(1)
  })

  it("leaves a press off the rows to whatever is around it", () => {
    mount(<Rows />)
    const event = pointer(host.querySelector("[data-footer]")!, "contextmenu")
    pointer(host.querySelector("[data-footer]")!, "pointerdown", "touch")
    expect([aimed.length, opened, pressed]).toEqual([0, 0, 0])
    expect(outside).toBe(1)
    expect(event.defaultPrevented).toBe(false)
  })

  it("aims a long press, and not a mouse press", () => {
    mount(<Rows />)
    pointer(host.querySelector("span")!, "pointerdown")
    expect(aimed).toEqual([])
    pointer(host.querySelector("span")!, "pointerdown", "touch")
    expect(aimed).toEqual(["a"])
    expect(pressed).toBe(2)
  })
})
