import { describe, expect, it } from "vitest"

import { linkTarget, linkText } from "./link-target"

describe("linkTarget", () => {
  it("opens web addresses, adding https when there is no scheme", () => {
    expect(linkTarget("url", "example.com")).toBe("https://example.com")
    expect(linkTarget("url", " https://example.com/a?b=1 ")).toBe("https://example.com/a?b=1")
    expect(linkTarget("url", "http://example.com")).toBe("http://example.com")
  })

  it("keeps unsafe or odd text plain", () => {
    expect(linkTarget("url", "javascript:alert(1)")).toBeNull()
    expect(linkTarget("url", "java\tscript:alert(1)")).toBeNull()
    expect(linkTarget("url", "file:///C:/x")).toBeNull()
    expect(linkTarget("url", "mailto:a@b.c")).toBeNull()
    expect(linkTarget("url", "two words")).toBeNull()
    expect(linkTarget("url", "")).toBeNull()
  })

  it("opens mail addresses as mailto", () => {
    expect(linkTarget("email", "sample@example.com")).toBe("mailto:sample@example.com")
    expect(linkTarget("email", "mailto:sample@example.com")).toBe("mailto:sample@example.com")
    expect(linkTarget("email", "not an address")).toBeNull()
    expect(linkTarget("email", "a@b.c?bcc=x@y.z")).toBeNull()
    expect(linkTarget("email", "mailto:a@b.c?subject=x&body=y")).toBeNull()
    expect(linkTarget("email", "https://example.com")).toBeNull()
  })

  it("opens phone numbers as tel", () => {
    expect(linkTarget("phone", "555 0100")).toBe("tel:5550100")
    expect(linkTarget("phone", "+47 (22) 12-34.56")).toBe("tel:+47(22)12-34.56")
    expect(linkTarget("phone", "call me")).toBeNull()
    expect(linkTarget("phone", "javascript:1")).toBeNull()
  })

  it("shows a web address without its scheme and closing slash", () => {
    expect(linkText("url", "https://example.com/")).toBe("example.com")
    expect(linkText("url", "http://example.com/a/")).toBe("example.com/a/")
    expect(linkText("url", "https://")).toBe("https://")
    expect(linkText("email", "mailto:sample@example.com")).toBe("mailto:sample@example.com")
  })

  it("leaves other types alone", () => {
    expect(linkTarget("text", "example.com")).toBeNull()
  })
})
