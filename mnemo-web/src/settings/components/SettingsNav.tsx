import { SearchField } from "@/components/ui/search-field"
import { useT } from "@/i18n/useT"

import type { SettingsCategory, SettingsSection } from "../types"
import { NavItem } from "./NavItem"

const SECTION_LABELS: Record<SettingsSection, string> = {
  you: "NavYou",
  app: "NavApp",
  modules: "NavModules",
  advanced: "NavAdvanced",
}

const SECTION_ORDER: SettingsSection[] = ["you", "app", "modules", "advanced"]

/**
 * The settings rail: search, then categories grouped by section.
 *
 * A panel with its own scroll rather than a column in the page, so a long category
 * list and a long page scroll independently and the rail never runs out from under
 * the page it belongs to.
 */
export function SettingsNav({
  categories,
  selectedId,
  onSelect,
  query,
  onQueryChange,
  onSubmitQuery,
}: {
  categories: SettingsCategory[]
  selectedId: string
  onSelect: (id: string) => void
  query: string
  onQueryChange: (next: string) => void
  /** Enter in the search field. */
  onSubmitQuery: () => void
}) {
  const t = useT()

  return (
    <nav aria-label={t("Settings", "Title")} className="scroll-thin flex w-[240px] flex-none flex-col overflow-y-auto bg-frame px-2 py-3 max-md:hidden">
      <SearchField
        value={query}
        onChange={onQueryChange}
        placeholder={t("Settings", "SearchPlaceholder")}
        onEnter={onSubmitQuery}
        className="mx-1 mb-1 mt-0.5 flex-none"
      />

      {SECTION_ORDER.map((section) => {
        const inSection = categories.filter((category) => category.section === section)
        if (inSection.length === 0) return null
        const label = t("Settings", SECTION_LABELS[section])

        return (
          <div key={section} role="group" aria-label={label} className="flex flex-col gap-px">
            <div className="px-2 pb-1 pt-4 text-[12px] font-medium text-ink-3">{label}</div>
            {inSection.map((category) => (
              <NavItem
                key={category.id}
                category={category}
                selected={category.id === selectedId}
                onSelect={() => onSelect(category.id)}
              />
            ))}
          </div>
        )
      })}
    </nav>
  )
}
