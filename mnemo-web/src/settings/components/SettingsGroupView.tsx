import { useT } from "@/i18n/useT"

import { isRowHidden } from "../schema"
import type { SettingsGroup, SettingsSchemaContext, SettingsRow } from "../types"
import { SettingRow } from "./SettingRow"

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
    <section className="mt-[26px] first:mt-4">
      {/* Sentence case, not letterspaced uppercase. An all-caps micro-label shouts a word like
          "APPLICATION" louder than the page title it sits under. */}
      {group.title ? <h2 className="border-b border-line pb-2 text-[13px] font-medium text-ink-3">{t("Settings", group.title)}</h2> : null}

      <RowList rows={rows} />
    </section>
  )
}

/** Renders rows in order, dropping the trailing divider so a group does not end on a line. */
function RowList({ rows }: { rows: SettingsRow[] }) {
  return (
    <>
      {rows.map((row, i) => (
        <SettingRow key={rowKey(row, i)} row={row} divider={i < rows.length - 1} />
      ))}
    </>
  )
}

function rowKey(row: SettingsRow, index: number): string {
  if ("key" in row) return row.key
  if ("id" in row && row.id) return row.id
  return String(index)
}
