import { afterEach, describe, expect, it } from "vitest"

import { windowPlatform } from "./platform"

const original = { platform: navigator.platform, agent: navigator.userAgent }

function pin(platform: string, userAgent: string): void {
  Object.defineProperty(navigator, "platform", { value: platform, configurable: true })
  Object.defineProperty(navigator, "userAgent", { value: userAgent, configurable: true })
}

afterEach(() => pin(original.platform, original.agent))

describe("windowPlatform", () => {
  it("reads macOS", () => {
    pin("MacIntel", "Mozilla/5.0 (Macintosh; Intel Mac OS X 14_0)")
    expect(windowPlatform()).toBe("mac")
  })

  it("reads Linux", () => {
    pin("Linux x86_64", "Mozilla/5.0 (X11; Linux x86_64)")
    expect(windowPlatform()).toBe("linux")
  })

  it("reads Windows and falls back to it", () => {
    pin("Win32", "Mozilla/5.0 (Windows NT 10.0; Win64; x64)")
    expect(windowPlatform()).toBe("windows")
  })

  it("does not take Android for Linux", () => {
    pin("Linux armv8l", "Mozilla/5.0 (Linux; Android 14)")
    expect(windowPlatform()).toBe("windows")
  })
})
