// @vitest-environment jsdom

import { act, StrictMode } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it } from "vitest"

import { TreeNav } from "./TreeNav"
import { useTabStop } from "./useTabStop"

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const keys = ["a", "b", "c", "d", "e"]
const renders = new Map<string, number>()

function Row({ treeKey }: { treeKey: string }) {
  const tabIndex = useTabStop(treeKey)
  renders.set(treeKey, (renders.get(treeKey) ?? 0) + 1)
  return <div role="treeitem" tabIndex={tabIndex} data-tree-key={treeKey} data-row-depth={0} />
}

// One element for the whole tree, as the sidebar passes it. Only a row's own subscription can re-render it.
const rows = (
  <>
    {keys.map((key) => (
      <Row key={key} treeKey={key} />
    ))}
  </>
)

let container: HTMLElement
let root: Root

beforeEach(() => {
  renders.clear()
  container = document.createElement("div")
  document.body.appendChild(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

const item = (key: string) => container.querySelector<HTMLElement>(`[data-tree-key="${key}"]`)!

describe("TreeNav tab stop", () => {
  it("re-renders only the row that loses the tab stop and the row that gains it", () => {
    act(() =>
      root.render(
        <StrictMode>
          <TreeNav
            label="t"
            keys={keys}
            items={keys.map((key) => ({ key, depth: 0 }))}
            fallbackKey="a"
            onToggle={() => {}}
            onFocusRow={() => {}}
            isDrawn={() => true}
          >
            {rows}
          </TreeNav>
        </StrictMode>,
      ),
    )
    expect(keys.map((key) => item(key).tabIndex)).toEqual([0, -1, -1, -1, -1])

    const before = new Map(renders)
    act(() => item("c").focus())
    expect(keys.map((key) => item(key).tabIndex)).toEqual([-1, -1, 0, -1, -1])

    const rerendered = keys.filter((key) => renders.get(key) !== before.get(key))
    expect(rerendered).toEqual(["a", "c"])
  })
})

describe("TreeNav with rows that are not all drawn", () => {
  it("steps through the whole tree and hands the focus to the caller", () => {
    const focused: string[] = []
    const all = ["a", "b", "c", "d", "e", "f"].map((key) => ({ key, depth: 0 }))
    act(() =>
      root.render(
        <TreeNav
          label="t"
          keys={all.map((entry) => entry.key)}
          items={all}
          fallbackKey="a"
          onToggle={() => {}}
          onFocusRow={(key) => focused.push(key)}
          isDrawn={(key) => key !== "f"}
        >
          {rows}
        </TreeNav>,
      ),
    )
    const press = (key: string) =>
      act(() => {
        item("a").dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }))
      })
    press("End")
    press("ArrowDown")
    expect(focused).toEqual(["f", "b"])
  })
})


describe("TreeNav when the focused row is removed", () => {
  it("keeps focus on the tree and moves on from the stop row", () => {
    const focused: string[] = []
    const all = keys.map((key) => ({ key, depth: 0 }))
    const show = (drawn: string[]) =>
      act(() =>
        root.render(
          <TreeNav
            label="t"
            keys={keys}
            items={all}
            fallbackKey="a"
            onToggle={() => {}}
            onFocusRow={(key) => focused.push(key)}
            isDrawn={(key) => drawn.includes(key)}
          >
            {drawn.map((key) => (
              <Row key={key} treeKey={key} />
            ))}
          </TreeNav>,
        ),
      )
    show(keys)
    act(() => item("c").focus())
    show(["a", "b", "d", "e"])

    const tree = container.querySelector<HTMLElement>('[role="tree"]')!
    expect(document.activeElement).toBe(tree)
    expect(tree.tabIndex).toBe(0)
    act(() => {
      tree.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true, cancelable: true }))
    })
    expect(focused).toEqual(["d"])
  })

  it("hands focus to the stop row when it is drawn again", () => {
    const all = keys.map((key) => ({ key, depth: 0 }))
    const show = (drawn: string[]) =>
      act(() =>
        root.render(
          <TreeNav label="t" keys={keys} items={all} fallbackKey="a" onToggle={() => {}} onFocusRow={() => {}} isDrawn={(key) => drawn.includes(key)}>
            {drawn.map((key) => (
              <Row key={key} treeKey={key} />
            ))}
          </TreeNav>,
        ),
      )
    show(keys)
    act(() => item("c").focus())
    show(["a", "b", "d", "e"])
    expect(document.activeElement).toBe(container.querySelector('[role="tree"]'))
    show(keys)
    expect(document.activeElement).toBe(item("c"))
  })
})
