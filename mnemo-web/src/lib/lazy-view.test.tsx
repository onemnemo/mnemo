// @vitest-environment jsdom

import { act, Component, type ReactNode, StrictMode } from "react"
import { createRoot, type Root } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { lazyView } from "./lazy-view"

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

const Page = ({ name }: { name: string }) => <p>{name}</p>
const Waiting = () => <i>waiting</i>

class Boundary extends Component<{ children: ReactNode }, { message: string | null }> {
  state = { message: null }
  static getDerivedStateFromError(error: Error) {
    return { message: error.message }
  }
  render() {
    return this.state.message ?? this.props.children
  }
}

let container: HTMLElement
let root: Root

beforeEach(() => {
  container = document.body.appendChild(document.createElement("div"))
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
  vi.restoreAllMocks()
})

describe("lazyView", () => {
  it("shows the fallback, then the view with its props", async () => {
    const View = lazyView(() => Promise.resolve(Page), Waiting)
    act(() => root.render(<StrictMode><View name="notes" /></StrictMode>))
    expect(container.innerHTML).toBe("<i>waiting</i>")
    await act(async () => {})
    expect(container.innerHTML).toBe("<p>notes</p>")
  })

  it("shows the view at once the next time it is mounted", async () => {
    const load = vi.fn(() => Promise.resolve(Page))
    const View = lazyView(load, Waiting)
    await act(async () => root.render(<View key="a" name="a" />))
    act(() => root.render(<View key="b" name="b" />))
    expect(container.innerHTML).toBe("<p>b</p>")
    expect(load).toHaveBeenCalledTimes(1)
  })

  it("gives a failed load to the error boundary and tries again on the next mount", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {})
    const load = vi.fn().mockRejectedValueOnce(new Error("no chunk")).mockResolvedValue(Page)
    const View = lazyView<{ name: string }>(load, Waiting)
    await act(async () => root.render(<Boundary key="a"><View name="a" /></Boundary>))
    expect(container.textContent).toBe("no chunk")
    await act(async () => root.render(<Boundary key="b"><View name="b" /></Boundary>))
    expect(container.innerHTML).toBe("<p>b</p>")
  })
})
