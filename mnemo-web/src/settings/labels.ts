import type { TranslateFn } from "@/i18n/types"

import type { Labelled, SettingOption } from "./types"

// Literal text wins for the few rows the desktop never translated.

export const SETTINGS_NS = "Settings"

export function rowTitle(row: Labelled, t: TranslateFn): string {
  return row.titleText ?? (row.title ? t(SETTINGS_NS, row.title) : "")
}

export function rowDescription(row: Labelled, t: TranslateFn): string {
  return row.descriptionText ?? (row.description ? t(SETTINGS_NS, row.description) : "")
}

export function optionLabel(option: SettingOption, t: TranslateFn): string {
  if (option.labelText) return option.labelText
  if (option.label) return t(SETTINGS_NS, option.label)
  return option.value ?? ""
}

/** Localized rows store the label. Their saved values change meaning with the language. */
export function optionValue(option: SettingOption, t: TranslateFn, localizedValues?: boolean): string {
  if (localizedValues) return optionLabel(option, t)
  return option.value ?? optionLabel(option, t)
}
