// @vitest-environment jsdom

/**
 * What a Tab or Enter on the map's own chrome must not do.
 *
 * Before these guards, the route treated every keydown on the canvas div as the map's: Tab always
 * added a child and Enter always added a sibling, even when focus was sitting on a toolbar button or
 * a flyout menu item. A keyboard user who tabbed onto that chrome lost the browser's own Tab/Enter the
 * moment they landed on it. Pinned here against a bare DOM tree, with none of the canvas or stores the
 * route itself needs.
 */
import { describe, expect, it } from "vitest"

import { focusCanvas, isChromeControl, isTyping, keyBelongsToMap } from "./route-guards"

describe("isTyping", () => {
  it("is true for the field elements a key could be typed into", () => {
    expect(isTyping(document.createElement("input"))).toBe(true)
    expect(isTyping(document.createElement("textarea"))).toBe(true)
    expect(isTyping(document.createElement("select"))).toBe(true)

    const editable = document.createElement("div")
    editable.setAttribute("contenteditable", "true")
    expect(isTyping(editable)).toBe(true)
  })

  it("is false for the canvas pane and for null", () => {
    expect(isTyping(document.createElement("div"))).toBe(false)
    expect(isTyping(document.createElement("button"))).toBe(false)
    expect(isTyping(null)).toBe(false)
  })
})

describe("isChromeControl", () => {
  it("is true for a button, a link, and the menu roles the flyouts use", () => {
    expect(isChromeControl(document.createElement("button"))).toBe(true)

    const link = document.createElement("a")
    link.href = "#"
    expect(isChromeControl(link)).toBe(true)

    for (const role of ["menuitem", "option", "tab", "menu"]) {
      const el = document.createElement("div")
      el.setAttribute("role", role)
      expect(isChromeControl(el)).toBe(true)
    }
  })

  it("is true for something nested inside a button, since that is what an icon press actually targets", () => {
    const button = document.createElement("button")
    const icon = document.createElement("span")
    button.append(icon)
    expect(isChromeControl(icon)).toBe(true)
  })

  it("is false for a bare link with no href, and for the canvas pane itself", () => {
    const link = document.createElement("a")
    expect(isChromeControl(link)).toBe(false)
    expect(isChromeControl(document.createElement("div"))).toBe(false)
    expect(isChromeControl(null)).toBe(false)
  })
})

describe("keyBelongsToMap", () => {
  const toolbarButton = () => {
    const bar = document.createElement("div")
    bar.dataset.mmToolbar = ""
    const button = document.createElement("button")
    bar.append(button)
    return button
  }

  it("gives the map every key pressed on the canvas", () => {
    expect(keyBelongsToMap(document.createElement("div"), "mindmap.add-child")).toBe(true)
  })

  it("keeps the map's keys out of an open menu, its empty stretches included", () => {
    const menu = document.createElement("div")
    menu.setAttribute("role", "menu")
    const gap = document.createElement("div")
    menu.append(gap)

    for (const action of ["mindmap.delete-selection", "mindmap.clear-selection", "mindmap.enter", "mindmap.copy"]) {
      expect(keyBelongsToMap(gap, action), action).toBe(false)
    }
  })

  it("lets tool keys and F6 through a focused toolbar button, and nothing a button answers itself", () => {
    const button = toolbarButton()
    for (const action of ["mindmap.shape-picker", "mindmap.tool-lasso", "mindmap.new-image", "mindmap.focus-toolbar"]) {
      expect(keyBelongsToMap(button, action), action).toBe(true)
    }
    expect(keyBelongsToMap(button, "mindmap.add-child")).toBe(false)
    expect(keyBelongsToMap(button, "mindmap.clear-selection")).toBe(false)
  })

  it("keeps tool keys away from buttons that are not on the toolbar, but not F6", () => {
    expect(keyBelongsToMap(document.createElement("button"), "mindmap.tool-pan")).toBe(false)
    expect(keyBelongsToMap(document.createElement("button"), "mindmap.focus-toolbar")).toBe(true)
  })
})

describe("focusCanvas", () => {
  it("skips a read only canvas and focuses the editable one", () => {
    const host = document.createElement("div")
    host.innerHTML =
      '<div id="peek" tabindex="-1" data-mm-canvas data-mm-readonly></div><div id="page" tabindex="0" data-mm-canvas></div>'
    document.body.append(host)
    focusCanvas(document)
    expect(document.activeElement?.id).toBe("page")
    host.remove()
  })
})
