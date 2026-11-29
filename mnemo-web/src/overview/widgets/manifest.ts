import type { WidgetSizeDto } from "@/api/types"
import type { TranslateFn } from "@/i18n/types"
import type { IconName } from "@/components/icon/icon-registry"

export type WidgetCategory = "study" | "cards" | "notes" | "community"

export type WidgetSettingType = "toggle" | "range" | "choice"

export interface WidgetSettingOption {
  value: string
  labelKey: string
}

export type WidgetOptionSource = "decks"

export interface WidgetSettingSchema {
  key: string
  labelKey: string
  type: WidgetSettingType
  // Always a string. Only the owning widget can decode it.
  defaultValue: string
  minimum?: number
  maximum?: number
  step?: number
  suffix?: string
  options?: WidgetSettingOption[]
  // Mutually exclusive with options.
  optionSource?: WidgetOptionSource
}

// The Host never calls IModule.RegisterWidgets, so size snapping and setting defaults live on this side.
export interface WidgetManifest {
  widgetId: string
  ns: string
  displayNameKey?: string
  descriptionKey?: string
  author: string
  sourceExtensionId?: string
  category: WidgetCategory
  icon: IconName
  // In preference order.
  supportedSizes: WidgetSizeDto[]
  defaultSize: WidgetSizeDto
  settings?: WidgetSettingSchema[]
  allowMultiple?: boolean
  frameless?: (size: WidgetSizeDto, renderColumns: number) => boolean
}

export type ManifestLookup = (widgetId: string) => WidgetManifest | undefined

export function widgetName(t: TranslateFn, manifest: WidgetManifest): string {
  return t(manifest.ns, manifest.displayNameKey ?? "Title")
}

// Compared by value because the DTO has no identity.
export function sameSize(a: WidgetSizeDto, b: WidgetSizeDto): boolean {
  return a.columns === b.columns && a.rows === b.rows
}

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

export function createDefaultSettings(manifest: WidgetManifest): Record<string, string> {
  const settings: Record<string, string> = {}
  for (const schema of manifest.settings ?? []) settings[schema.key] = schema.defaultValue
  return settings
}
