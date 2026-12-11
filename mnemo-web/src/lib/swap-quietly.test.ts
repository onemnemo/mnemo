// @vitest-environment jsdom

import { afterEach, describe, expect, it, vi } from "vitest"

import { swapQuietly } from "./swap-quietly"

type Doc = { getAnimations?: () => unknown[] }

afterEach(() => {
  delete (document as Doc).getAnimations
})

const transition = () => ({ transitionProperty: "color", finish: vi.fn() })

describe("swapQuietly", () => {
  it("ends the transitions the change starts and the ones those start in turn", () => {
    const hover = transition()
    const keyframes = { finish: vi.fn() }
    const parent = transition()
    const child = transition()
    let running: unknown[] = [hover, keyframes]
    parent.finish.mockImplementation(() => (running = [hover, keyframes, child]))
    child.finish.mockImplementation(() => (running = [hover, keyframes]))
    ;(document as Doc).getAnimations = () => running

    swapQuietly(() => (running = [hover, keyframes, parent]))

    expect(parent.finish).toHaveBeenCalledOnce()
    expect(child.finish).toHaveBeenCalledOnce()
    expect(hover.finish).not.toHaveBeenCalled()
    expect(keyframes.finish).not.toHaveBeenCalled()
  })

  it("gives up on a transition that never ends", () => {
    const stuck = transition()
    let on = false
    ;(document as Doc).getAnimations = () => (on ? [stuck] : [])
    swapQuietly(() => (on = true))
    expect(stuck.finish.mock.calls.length).toBeLessThan(10)
  })

  it("only makes the change where animations cannot be read", () => {
    const change = vi.fn()
    swapQuietly(change)
    expect(change).toHaveBeenCalledOnce()
  })
})
