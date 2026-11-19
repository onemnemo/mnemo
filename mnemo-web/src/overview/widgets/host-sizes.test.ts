/**
 * The Host snaps a stored board to the sizes its own manifests list, so a size only the web offers
 * would not survive a reload. This reads the Host's manifests and compares them with the web's.
 */

import { readFileSync } from "node:fs"

import { describe, expect, it } from "vitest"

import { allWidgets } from "./registry"

const source = readFileSync(
  new URL("../../../../Mnemo.Infrastructure/Modules/Overview/OverviewWidgetManifests.cs", import.meta.url),
  "utf8",
)

function hostSizes(): Map<string, string[]> {
  const sizes = new Map<string, string[]>()
  for (const block of source.split(/WidgetId = /).slice(1)) {
    const id = /^"([^"]+)"/.exec(block)?.[1]
    const list = /SupportedSizes = \[([^\]]*)\]/.exec(block)?.[1]
    if (!id || list === undefined) continue
    const spans = [...list.matchAll(/new WidgetSize\((\d+), (\d+)\)/g)].map((match) => `${match[1]}x${match[2]}`)
    sizes.set(id, spans.sort())
  }
  return sizes
}

describe("Host widget manifests", () => {
  const host = hostSizes()

  it("are found in the Host source", () => {
    expect(host.size).toBeGreaterThanOrEqual(5)
  })

  it.each(allWidgets().map((widget) => widget.manifest))("list the same sizes as the web manifest of $widgetId", (manifest) => {
    const onHost = host.get(manifest.widgetId)
    if (onHost === undefined) return
    const onWeb = manifest.supportedSizes.map((size) => `${size.columns}x${size.rows}`).sort()
    expect(onHost).toEqual(onWeb)
  })
})
