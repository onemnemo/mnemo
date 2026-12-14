import type { ReactNode } from "react"

import { AppIcon } from "@/components/icon/AppIcon"
import { Button } from "@/components/ui/button"
import { useReviewSettings } from "@/flashcards/presets/store"
import { useT } from "@/i18n/useT"
import type { TranslateFn } from "@/i18n/types"
import { openExternally } from "@/lib/external"
import { toast } from "@/stores/toast"
import { openReleaseNotes } from "@/whats-new/store"

import { openHostFolder, type HostFolder } from "../folders"
import { optionLabel, optionValue, rowDescription, rowTitle } from "../labels"
import { useSecretIsSet, useSettingsStore, useSettingValue } from "../store"
import type {
  ActionRow,
  DropdownRow,
  SettingsRow,
  StepSliderRow,
  TextRow,
  ToggleRow,
} from "../types"
import { CustomRow } from "./CustomRow"
import { SettingRowShell } from "./SettingRowShell"
import { SelectControl } from "./controls/SelectControl"
import { StepSliderControl } from "./controls/StepSliderControl"
import { TextControl } from "./controls/TextControl"
import { Switch } from "@/components/ui/switch"

export function SettingRow({ row }: { row: SettingsRow }) {
  const t = useT()

  switch (row.kind) {
    case "subheader":
      return (
        <div data-subheader className="pb-1 pt-6 text-[12.5px] font-medium text-ink-3">
          {rowTitle(row, t)}
        </div>
      )
    case "notice":
      return <SettingRowShell title={rowTitle(row, t)} description={rowDescription(row, t)} />
    case "toggle":
      return <ToggleSettingRow row={row} t={t} />
    case "dropdown":
      return <DropdownSettingRow row={row} t={t} />
    case "text":
      return <TextSettingRow row={row} t={t} />
    case "slider":
      return <SliderSettingRow row={row} t={t} />
    case "action":
      return <ActionSettingRow row={row} t={t} />
    case "custom":
      return <CustomRow row={row} />
  }
}

function ToggleSettingRow({ row, t }: { row: ToggleRow; t: TranslateFn }) {
  const value = useSettingValue(row.key, row.defaultValue)
  const setValue = useSettingsStore((s) => s.setValue)
  const title = rowTitle(row, t)

  return (
    <SettingRowShell title={title} description={rowDescription(row, t)}>
      <Switch checked={value} onChange={(next) => void setValue(row.key, next)} label={title} />
    </SettingRowShell>
  )
}

function DropdownSettingRow({ row, t }: { row: DropdownRow; t: TranslateFn }) {
  const setValue = useSettingsStore((s) => s.setValue)
  const choices = row.options.map((o) => ({
    value: optionValue(o, t, row.localizedValues),
    label: optionLabel(o, t),
  }))
  const stored = useSettingValue(row.key, row.defaultValue)
  const title = rowTitle(row, t)

  // A stored value missing from the list falls back to the default so the trigger is not blank.
  const fallback = row.options.find((o) => o.label === row.defaultValue || o.value === row.defaultValue)
  const value = choices.some((c) => c.value === stored)
    ? stored
    : ((fallback && optionValue(fallback, t, row.localizedValues)) ?? choices[0]?.value ?? "")

  return (
    <SettingRowShell
      title={title}
      description={rowDescription(row, t)}
      dimmed={row.disabled}
    >
      <SelectControl
        size="row"
        variant="ghost"
        value={value}
        choices={choices}
        onChange={(next) => void setValue(row.key, next)}
        disabled={row.disabled}
        label={title}
      />
    </SettingRowShell>
  )
}

function TextSettingRow({ row, t }: { row: TextRow; t: TranslateFn }) {
  const setValue = useSettingsStore((s) => s.setValue)
  const stored = useSettingValue(row.key, row.defaultValue)
  const secretIsSet = useSecretIsSet(row.key)
  const title = rowTitle(row, t)

  // Secrets are never sent back so the field starts empty.
  const value = row.secret ? "" : stored
  const placeholder = row.secret && secretIsSet ? "••••••••••••" : row.placeholder

  return (
    <SettingRowShell title={title} description={rowDescription(row, t)}>
      <TextControl
        value={value}
        onCommit={(next) => void setValue(row.key, next)}
        label={title}
        placeholder={placeholder}
        secret={row.secret}
      />
    </SettingRowShell>
  )
}

function SliderSettingRow({ row, t }: { row: StepSliderRow; t: TranslateFn }) {
  const setValue = useSettingsStore((s) => s.setValue)
  const steps = row.options.map((o) => optionValue(o, t, row.localizedValues))
  const stored = useSettingValue(row.key, row.defaultValue)
  const title = rowTitle(row, t)

  return (
    <SettingRowShell title={title} description={rowDescription(row, t)}>
      <StepSliderControl
        steps={steps}
        value={stored}
        onChange={(next) => void setValue(row.key, next)}
        label={title}
      />
    </SettingRowShell>
  )
}

function ActionSettingRow({ row, t }: { row: ActionRow; t: TranslateFn }) {
  const label = row.buttonLabelText ?? (row.buttonLabel ? t("Settings", row.buttonLabel) : "")
  const variant = row.destructive ? "danger" : "outline"
  const press = actionPress(row, t)

  return (
    <SettingRowShell title={rowTitle(row, t)} description={rowDescription(row, t)}>
      {press ? (
        <Button variant={variant} size="sm" onClick={press.run} trailing={press.icon}>
          {label}
        </Button>
      ) : (
        // Disabled rather than a button that silently does nothing when pressed.
        <Button variant={variant} size="sm" disabled>
          {label}
        </Button>
      )}
    </SettingRowShell>
  )
}

function actionPress(row: ActionRow, t: TranslateFn): { run: () => void; icon: ReactNode } | undefined {
  if (row.href) {
    return { run: () => openExternally(row.href!), icon: <ActionIcon name="external-link" /> }
  }

  if (!row.action) return undefined

  switch (row.action) {
    case "open-log-folder":
      return { run: () => revealFolder("logs", t), icon: <ActionIcon name="folder-open" /> }

    case "open-data-folder":
      return { run: () => revealFolder("data", t), icon: <ActionIcon name="folder-open" /> }

    case "open-release-notes":
      return { run: openReleaseNotes, icon: undefined }

    case "open-review-presets":
      return { run: () => useReviewSettings.getState().open(), icon: undefined }

    case "preview-whats-new":
      return { run: () => void import("@/whats-new/preview").then((m) => m.previewWhatsNew()), icon: undefined }
  }

  // The never annotation makes an unhandled name a build failure.
  const unhandled: never = row.action
  throw new Error(`[settings] no handler for action row "${String(unhandled)}"`)
}

function ActionIcon({ name }: { name: string }) {
  return <AppIcon name={name} size={13} strokeWidth={1.7} className="text-ink-icon" />
}

function revealFolder(target: HostFolder, t: TranslateFn): void {
  void openHostFolder(target).then((failure) => {
    if (!failure) return
    toast.warning(t("Settings", failure === "missing" ? "FolderMissing" : "FolderOpenFailed"))
  })
}
