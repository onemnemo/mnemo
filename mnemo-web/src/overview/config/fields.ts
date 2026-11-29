import type { WidgetSettingSchema } from "../widgets/manifest"

// Matches .NET double.TryParse with NumberStyles.Float.
const FLOAT = /^[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$/

export interface ToggleFieldValue {
  type: "toggle"
  value: boolean
}
export interface RangeFieldValue {
  type: "range"
  value: number
}
export interface ChoiceFieldValue {
  type: "choice"
  // Empty only when the schema declares no options.
  value: string
}

export type FieldValue = ToggleFieldValue | RangeFieldValue | ChoiceFieldValue

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

export function decodeField(schema: WidgetSettingSchema, bag: Record<string, string> | undefined): FieldValue {
  const current = bag?.[schema.key] ?? schema.defaultValue

  switch (schema.type) {
    case "toggle":
      // Anything other than true is false. The schema default does not apply.
      return { type: "toggle", value: current.trim().toLowerCase() === "true" }

    case "range": {
      const min = schema.minimum ?? 0
      const max = schema.maximum ?? min
      const text = current.trim()
      // Falls back to the minimum. The read path uses the default instead.
      if (!FLOAT.test(text)) return { type: "range", value: min }
      return { type: "range", value: clamp(Number(text), min, max) }
    }

    case "choice": {
      const options = schema.options ?? []
      const match = options.find((option) => option.value === current)
      // With no options at all the value stays empty and encode writes the default.
      return { type: "choice", value: match?.value ?? options[0]?.value ?? "" }
    }
  }
}

export function encodeField(schema: WidgetSettingSchema, value: FieldValue): string {
  switch (value.type) {
    case "toggle":
      return value.value ? "true" : "false"
    case "range":
      return String(Math.round(value.value))
    case "choice":
      return value.value !== "" ? value.value : schema.defaultValue
  }
}

export function decodeAll(
  schemas: readonly WidgetSettingSchema[],
  bag: Record<string, string> | undefined,
): Record<string, FieldValue> {
  const fields: Record<string, FieldValue> = {}
  for (const schema of schemas) fields[schema.key] = decodeField(schema, bag)
  return fields
}

// Every key is written so the stored set stays complete.
export function encodeAll(
  schemas: readonly WidgetSettingSchema[],
  fields: Record<string, FieldValue>,
): Record<string, string> {
  const values: Record<string, string> = {}
  for (const schema of schemas) {
    const field = fields[schema.key]
    if (field !== undefined) values[schema.key] = encodeField(schema, field)
  }
  return values
}
