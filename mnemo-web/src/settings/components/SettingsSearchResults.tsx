import { AppIcon } from "@/components/icon/AppIcon"
import { tPlural } from "@/i18n/plural"
import { useT } from "@/i18n/useT"

import type { SettingsSearchMatch } from "../search"
import type { SettingsCategory } from "../types"
import { SettingRow } from "./SettingRow"
import { Section, SettingsPageShell } from "./kit"

/** Matched pages, then matched rows tagged with where they live. */
export function SettingsSearchResults({
  query,
  matches,
  pages,
  onOpenPage,
}: {
  query: string
  matches: SettingsSearchMatch[]
  pages: SettingsCategory[]
  onOpenPage: (id: string) => void
}) {
  const t = useT()

  const groups = matches.reduce<Map<string, SettingsSearchMatch[]>>((acc, match) => {
    const bucket = acc.get(match.breadcrumb)
    if (bucket) bucket.push(match)
    else acc.set(match.breadcrumb, [match])
    return acc
  }, new Map())

  const total = matches.length + pages.length

  return (
    <SettingsPageShell
      title={t("Settings", "SearchResults")}
      description={
        total > 0
          ? tPlural(t, "Settings", "SearchResultsSubtitle", total, { 1: query })
          : t("Settings", "SearchNoResultsFormat", { 0: query })
      }
    >
      {pages.length > 0 ? (
        <Section title={t("Settings", "SearchPages")} level={3} className="mt-6">
          {pages.map((category) => (
            <button
              key={category.id}
              type="button"
              onClick={() => onOpenPage(category.id)}
              className="flex w-full items-center gap-3 py-[13px] text-left"
            >
              <AppIcon name={category.icon} size={16} strokeWidth={1.5} className="shrink-0 text-ink-3" />
              <span className="min-w-0 flex-1">
                <span className="block font-[550] text-ink">{t("Settings", category.title)}</span>
                {category.subtitle ? (
                  <span className="mt-0.5 block text-[13px] leading-snug text-ink-3">
                    {t("Settings", category.subtitle)}
                  </span>
                ) : null}
              </span>
              <AppIcon name="chevron-right" size={14} strokeWidth={1.8} className="shrink-0 text-ink-3" />
            </button>
          ))}
        </Section>
      ) : null}

      {[...groups].map(([breadcrumb, rows]) => (
        // The breadcrumb is where the row lives, which is the one thing a result needs to say
        // that the row itself does not.
        <Section key={breadcrumb} title={breadcrumb} level={3} className="mt-6">
          {rows.map((match, i) => (
            <SettingRow key={`${breadcrumb}:${i}`} row={match.row} />
          ))}
        </Section>
      ))}
    </SettingsPageShell>
  )
}
