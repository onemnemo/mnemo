// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it } from "vitest"

import { escapeContextOf, escapeShouldClosePeek, isEditableElement } from "./escape"

const OPEN = {
  defaultPrevented: false,
  overlayOpen: false,
  focusIsEditable: false,
  closable: true,
} as const

let panel: HTMLElement
let editor: HTMLElement

beforeEach(() => {
  panel = document.createElement("aside")
  panel.tabIndex = -1
  document.body.append(panel)

  editor = document.createElement("div")
  editor.setAttribute("contenteditable", "true")
  editor.tabIndex = 0
  document.body.append(editor)
})

afterEach(() => {
  document.body.innerHTML = ""
})

describe("escape rules", () => {
  it("closes a peek when nothing editable holds focus", () => {
    expect(escapeShouldClosePeek(OPEN)).toBe(true)
  })

  it("leaves the key alone once somebody ahead of it answered", () => {
    expect(escapeShouldClosePeek({ ...OPEN, defaultPrevented: true })).toBe(false)
  })

  it("leaves the key to an open menu or dialog", () => {
    expect(escapeShouldClosePeek({ ...OPEN, overlayOpen: true })).toBe(false)
  })

  it("does nothing when the peek is not closable", () => {
    expect(escapeShouldClosePeek({ ...OPEN, closable: false })).toBe(false)
  })

  it("does not steal the key from a caret in the main editor", () => {
    expect(escapeShouldClosePeek({ ...OPEN, focusIsEditable: true })).toBe(false)
  })

  it("does not close on a field inside the panel", () => {
    expect(escapeShouldClosePeek({ ...OPEN, focusIsEditable: true })).toBe(false)
  })
})

describe("what counts as editable", () => {
  it("counts a text field and a live editor", () => {
    const input = document.createElement("input")
    input.type = "text"
    expect(isEditableElement(input)).toBe(true)
    expect(isEditableElement(document.createElement("textarea"))).toBe(true)
    expect(isEditableElement(editor)).toBe(true)
  })

  it("does not count a checkbox, a button, or a read-only editor mount", () => {
    const checkbox = document.createElement("input")
    checkbox.type = "checkbox"
    expect(isEditableElement(checkbox)).toBe(false)
    expect(isEditableElement(document.createElement("button"))).toBe(false)

    const readOnly = document.createElement("div")
    readOnly.setAttribute("contenteditable", "false")
    expect(isEditableElement(readOnly)).toBe(false)
  })

  it("reads the host rather than the node the press landed on", () => {
    const span = document.createElement("span")
    editor.append(span)
    expect(isEditableElement(span)).toBe(true)
  })
})

describe("reading the context off a real event", () => {
  it("sees the caret in the main editor", () => {
    editor.focus()
    const context = escapeContextOf(new KeyboardEvent("keydown", { key: "Escape" }), true)

    expect(context.focusIsEditable).toBe(true)
    expect(escapeShouldClosePeek(context)).toBe(false)
  })

  it("sees a field inside the panel", () => {
    const composer = document.createElement("textarea")
    panel.append(composer)
    composer.focus()

    const context = escapeContextOf(new KeyboardEvent("keydown", { key: "Escape" }), true)
    expect(context.focusIsEditable).toBe(true)
    expect(escapeShouldClosePeek(context)).toBe(false)
  })

  it("closes with focus on the panel itself, which is not a field", () => {
    panel.focus()
    const context = escapeContextOf(new KeyboardEvent("keydown", { key: "Escape" }), true)

    expect(context.focusIsEditable).toBe(false)
    expect(escapeShouldClosePeek(context)).toBe(true)
  })

  it("sees an open menu anywhere in the document", () => {
    const menu = document.createElement("div")
    menu.setAttribute("role", "menu")
    document.body.append(menu)

    const context = escapeContextOf(new KeyboardEvent("keydown", { key: "Escape" }), true)
    expect(context.overlayOpen).toBe(true)
  })
})
