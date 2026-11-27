/**
 * Widget manifests, hand-authored on the client and never fetched.
 *
 * The Host registers IWidgetRegistry but never calls IModule.RegisterWidgets, so every manifest
 * lookup the C# layout store makes behind /api/overview/layout resolves to null. Sizes are not
 * snapped there and migrated settings come back as an empty bag. Rather than build a second
 * registry in C# to serve one code path, the port owns snapping and setting defaults, which is why
 * these types and the two derivations below live on this side of the wire.
 *
 * Mirrors Mnemo.Core/Models/Widgets/WidgetManifest.cs. Not a wire type, so it stays here rather
 * than in @/api/types: nothing in it is ever sent or received.
 */

import type { WidgetSizeDto } from "@/api/types"
import type { TranslateFn } from "@/i18n/types"
import type { IconName } from "@/components/icon/icon-registry"

/**
 * How the library groups widgets.
 *
 * Named after what a widget is *about* rather than what it is made of. "Statistics" and
 * "Insights" were a distinction only the person who wrote them could apply, and a reader
 * looking for their streak has no way to guess which one it lives under.
 */
export type WidgetCategory = "study" | "cards" | "notes" | "community"

export type WidgetSettingType = "toggle" | "range" | "choice"

export interface WidgetSettingOption {
  value: string
  labelKey: string
}

/**
 * Where a choice's options come from when the manifest cannot name them.
 *
 * Only the deck picker needs this: its options are the user's own decks, so they are not
 * known when the manifest is written and they change while the app is running. The config
 * dialog resolves the source; every other layer treats the stored value as an opaque string,
 * which is what keeps a setting pointed at a deleted deck from being a special case here.
 */
export type WidgetOptionSource = "decks"

export interface WidgetSettingSchema {
  key: string
  labelKey: string
  type: WidgetSettingType
  /** Always a string, culture-invariant. The owning widget is the only thing that can decode it. */
  defaultValue: string
  minimum?: number
  maximum?: number
  step?: number
  /** Range settings only: appended to the value readout, e.g. a "d" for days. */
  suffix?: string
  /** Choice settings only. */
  options?: WidgetSettingOption[]
  /** Choice settings only, and mutually exclusive with {@link options}. */
  optionSource?: WidgetOptionSource
}

/**
 * Static description of a widget type: identity, presentation keys, sizing contract and config
 * schema. Pure data, so the library can list a widget without instantiating it.
 */
export interface WidgetManifest {
  widgetId: string
  /** Translation namespace that resolves the display, description and setting label keys. */
  ns: string
  /** Defaults to "Title" at the call site. */
  displayNameKey?: string
  /** Defaults to "Description" at the call site. */
  descriptionKey?: string
  author: string
  /** Owning extension id; absent means built-in. */
  sourceExtensionId?: string
  category: WidgetCategory
  icon: IconName
  /** Sizes the widget offers, in preference order. Must contain {@link defaultSize}. */
  supportedSizes: WidgetSizeDto[]
  defaultSize: WidgetSizeDto
  settings?: WidgetSettingSchema[]
  /**
   * Whether the board may hold more than one.
   *
   * False for all but the deck spotlight, and the test is not "would a second one fit" but
   * "would a second one say something different": two spotlights pointed at two decks do, two
   * streak counters do not.
   */
  allowMultiple?: boolean
  /**
   * Whether the tile leaves out its fill at this size, for a widget that draws its own cards and
   * wants them straight on the board. Asked with the span and the width the widget will compose for.
   */
  frameless?: (size: WidgetSizeDto, renderColumns: number) => boolean
}

/**
 * widgetId to manifest, or undefined when nothing is registered under that id.
 *
 * Passed in rather than imported wherever it is needed, so the state layer can be exercised
 * without the widget registry, and so a build shipped without a widget is a case the callers of
 * this can actually be tested against.
 */
export type ManifestLookup = (widgetId: string) => WidgetManifest | undefined

/** A widget's display name. */
export function widgetName(t: TranslateFn, manifest: WidgetManifest): string {
  return t(manifest.ns, manifest.displayNameKey ?? "Title")
}

/** Grid spans are compared by value everywhere; the DTO is a plain pair with no identity. */
export function sameSize(a: WidgetSizeDto, b: WidgetSizeDto): boolean {
  return a.columns === b.columns && a.rows === b.rows
}

/**
 * The closest size the widget actually offers, by column distance and then row distance.
 *
 * Ties keep declaration order, which is why this scans instead of sorting: supportedSizes is
 * written in preference order, and the first of two equally distant sizes is the preferred one.
 * Returns a fresh object so a caller storing it cannot alias the manifest's own array.
 */
export function nearestSupportedSize(manifest: WidgetManifest, size: WidgetSizeDto): WidgetSizeDto {
  const sizes = manifest.supportedSizes
  if (sizes.length === 0) return { ...manifest.defaultSize }

  let best = sizes[0]
  for (const candidate of sizes) {
    if (sameSize(candidate, size)) return { ...candidate }

    const columnDelta = Math.abs(candidate.columns - size.columns) - Math.abs(best.columns - size.columns)
    if (columnDelta < 0) best = candidate
    else if (columnDelta === 0 && Math.abs(candidate.rows - size.rows) < Math.abs(best.rows - size.rows)) best = candidate
  }

  return { ...best }
}

/** A settings bag seeded from the schema's declared defaults. Fresh, never shared. */
export function createDefaultSettings(manifest: WidgetManifest): Record<string, string> {
  const settings: Record<string, string> = {}
  for (const schema of manifest.settings ?? []) settings[schema.key] = schema.defaultValue
  return settings
}
