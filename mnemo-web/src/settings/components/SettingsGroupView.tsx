import { useT } from "@/i18n/useT"

import { isRowHidden } from "../schema"
import type { SettingsGroup, SettingsSchemaContext, SettingsRow } from "../types"
import { SettingRow } from "./SettingRow"
import { Section } from "./kit"

/** One group: an optional heading, then its rows. */
export function SettingsGroupView({
  group,
  context,
}: {
  group: SettingsGroup
  context: SettingsSchemaContext
}) {
  const t = useT()
  const rows = group.rows.filter((row) => !isRowHidden(row, context))
  if (rows.length === 0) return null

  return (
    <Section title={group.title ? t("Settings", group.title) : undefined} className="first:mt-4">
      {rows.map((row, i) => (
        <SettingRow key={rowKey(row, i)} row={row} />
      ))}
    </Section>
  )
}

function rowKey(row: SettingsRow, index: number): string {
  if ("key" in row) return row.key
  if ("id" in row && row.id) return row.id
  return String(index)
}
