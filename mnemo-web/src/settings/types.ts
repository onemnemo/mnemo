// Toggles persist a JSON boolean and every other value row persists a string.

/** Which nav section a category is listed under. */
export type SettingsSection = "you" | "app" | "modules" | "advanced"

export interface SettingsSchemaContext {
  developerGateUnlocked: boolean
  developerMode: boolean
  /** True if the host can sync on this platform. Shows the Sync category. */
  syncAvailable: boolean
  /** Sync is turned on for this library. Its page stays reachable to turn it off. */
  syncOn?: boolean
}

export interface Labelled {
  title?: string
  /** Wins over title for rows the desktop never translated. */
  titleText?: string
  description?: string
  descriptionText?: string
}

export interface SettingOption {
  /** Omitted with localizedValues because the label itself is stored. */
  value?: string
  label?: string
  labelText?: string
}

interface RowBase extends Labelled {
  /** Required for rows without a storage key. */
  id?: string
}

interface ValueRowBase extends RowBase {
  /** Identical to the key the desktop reads and writes. */
  key: string
}

export interface ToggleRow extends ValueRowBase {
  kind: "toggle"
  defaultValue: boolean
}

export interface DropdownRow extends ValueRowBase {
  kind: "dropdown"
  options: SettingOption[]
  defaultValue: string
  /** Stored as the translated label because the Avalonia app reads the same database during the port. */
  localizedValues?: boolean
  disabled?: boolean
}

/** Secret values are write-only since the API never returns them. */
export interface TextRow extends ValueRowBase {
  kind: "text"
  defaultValue: string
  secret?: boolean
  placeholder?: string
}

export interface StepSliderRow extends ValueRowBase {
  kind: "slider"
  options: SettingOption[]
  defaultValue: string
  localizedValues?: boolean
}

export interface SubheaderRow extends RowBase {
  kind: "subheader"
  id: string
}

export interface NoticeRow extends RowBase {
  kind: "notice"
  id: string
}

export type ActionRowAction =
  | "open-log-folder"
  | "open-data-folder"
  | "open-release-notes"
  | "preview-whats-new"
  | "open-review-presets"

export interface ActionRow extends RowBase {
  kind: "action"
  id: string
  buttonLabel?: string
  buttonLabelText?: string
  destructive?: boolean
  href?: string
  /** A row has this or href and never both. */
  action?: ActionRowAction
}

export interface CustomRow extends RowBase {
  kind: "custom"
  id: CustomRowId
}

export type CustomRowId =
  | "language"
  | "theme-gallery"
  | "reduce-motion"
  | "accent-picker"
  | "profile-picture"
  | "profile-colour"
  | "check-for-updates"
  | "release-channel"
  | "about-identity"
  | "day-start-hour"
  | "shared-limit"

export type SettingsRow =
  | ToggleRow
  | DropdownRow
  | TextRow
  | StepSliderRow
  | SubheaderRow
  | NoticeRow
  | ActionRow
  | CustomRow

export type ValueRow = ToggleRow | DropdownRow | TextRow | StepSliderRow

export interface SettingsGroup {
  id: string
  title?: string
  rows: SettingsRow[]
}

export type SettingsPageId = "keyboard" | "proofing" | "storage" | "sync"

export interface SettingsCategory {
  id: string
  title: string
  icon: string
  /** Words people search for when they do not know the page name. */
  keywords?: string[]
  section: SettingsSection
  groups: SettingsGroup[]
  page?: SettingsPageId
  visible?: (context: SettingsSchemaContext) => boolean
}

// Mirrors Mnemo.Host/Contracts/SettingsValuesDto.cs and ThemeDto.cs. The C# side is authoritative.

/**
 * A value sent in another kind is refused by the PUT rather than coerced.
 */
export type SettingValue = boolean | string | readonly string[]

/** Keys with nothing stored are absent so the schema default applies. */
export interface SettingsValues {
  values: Record<string, SettingValue>
  secrets: Record<string, boolean>
}

export interface AppInfo {
  version: string
  dev: boolean
}
