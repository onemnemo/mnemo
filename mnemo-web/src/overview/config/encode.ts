import type { WidgetSettingSchema } from "../widgets/manifest"

// Matches .NET int.TryParse with NumberStyles.Integer. Number() is looser.
const INTEGER = /^[+-]?\d+$/

export function getString(bag: Record<string, string> | undefined, schema: WidgetSettingSchema): string {
  const stored = bag?.[schema.key]
  return stored !== undefined && stored.trim() !== "" ? stored : schema.defaultValue
}

export function getInt(bag: Record<string, string> | undefined, schema: WidgetSettingSchema): number {
  const parse = (raw: string) => (INTEGER.test(raw.trim()) ? Number(raw.trim()) : undefined)
  // The schema default is parsed too so a manifest typo gives 0 rather than NaN.
  return parse(getString(bag, schema)) ?? parse(schema.defaultValue) ?? 0
}

export function getBool(bag: Record<string, string> | undefined, schema: WidgetSettingSchema): boolean {
  const parse = (raw: string) => {
    const text = raw.trim().toLowerCase()
    return text === "true" ? true : text === "false" ? false : undefined
  }
  return parse(getString(bag, schema)) ?? parse(schema.defaultValue) ?? false
}

// Culture invariant. Never format a value into this bag for display.
export const fromInt = (value: number) => String(Math.trunc(value))

export const fromBool = (value: boolean) => (value ? "true" : "false")

function schemaFor(manifest: SettingsOwner, key: string): WidgetSettingSchema | undefined {
  return manifest.settings?.find((schema) => schema.key === key)
}

interface SettingsOwner {
  settings?: WidgetSettingSchema[]
}

export function settingString(manifest: SettingsOwner, bag: Record<string, string> | undefined, key: string): string {
  const schema = schemaFor(manifest, key)
  return schema === undefined ? "" : getString(bag, schema)
}

export function settingInt(manifest: SettingsOwner, bag: Record<string, string> | undefined, key: string): number {
  const schema = schemaFor(manifest, key)
  return schema === undefined ? 0 : getInt(bag, schema)
}

export function settingBool(manifest: SettingsOwner, bag: Record<string, string> | undefined, key: string): boolean {
  const schema = schemaFor(manifest, key)
  return schema !== undefined && getBool(bag, schema)
}
