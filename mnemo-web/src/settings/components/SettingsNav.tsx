import { AppIcon } from "@/components/icon/AppIcon"
import { useT } from "@/i18n/useT"
import { cn } from "@/lib/utils"
import { ProfileMark } from "@/profile/ProfileMark"
import { useProfileIdentity } from "@/profile/useProfileIdentity"

import { UNTRANSLATED_CATEGORY_TITLES } from "../schema"
import type { SettingsCategory, SettingsSection } from "../types"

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
      <SettingsSearchField
        query={query}
        onQueryChange={onQueryChange}
        onSubmitQuery={onSubmitQuery}
        className="mx-1 mb-1 mt-0.5"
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

/** The search box, in the rail on a wide window and above the page dropdown on a narrow one. */
export function SettingsSearchField({
  query,
  onQueryChange,
  onSubmitQuery,
  className,
}: {
  query: string
  onQueryChange: (next: string) => void
  /** Enter in the field. */
  onSubmitQuery: () => void
  className?: string
}) {
  const t = useT()

  return (
    <label
      className={cn(
        "flex h-8 flex-none items-center gap-2 rounded-lg bg-frame-hover px-2.5 text-ink-3 focus-within:shadow-[inset_0_0_0_1.5px_var(--accent)]",
        className,
      )}
    >
      <AppIcon name="search" size={15} strokeWidth={1.7} className="shrink-0" />
      <input
        value={query}
        onChange={(event) => onQueryChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter") onSubmitQuery()
        }}
        placeholder={t("Settings", "SearchPlaceholder")}
        aria-label={t("Settings", "SearchPlaceholder")}
        className="min-w-0 flex-1 bg-transparent text-[14px] text-ink outline-none placeholder:text-ink-3"
      />
    </label>
  )
}

function NavItem({
  category,
  selected,
  onSelect,
}: {
  category: SettingsCategory
  selected: boolean
  onSelect: () => void
}) {
  const t = useT()
  const title = UNTRANSLATED_CATEGORY_TITLES[category.id] ?? t("Settings", category.title)

  return (
    <button
      type="button"
      onClick={onSelect}
      aria-current={selected ? "page" : undefined}
      className={cn(
        "flex h-[30px] w-full flex-none items-center gap-2.5 rounded-md px-2 text-left text-[14px] transition-colors duration-[var(--duration-fast)]",
        "focus-visible:outline-none focus-visible:shadow-[inset_0_0_0_1.5px_var(--accent)]",
        selected ? "bg-frame-active font-medium text-ink" : "text-ink-2 hover:bg-frame-hover hover:text-ink",
      )}
    >
      <span aria-hidden className={cn("grid size-4 flex-none place-items-center", !selected && "text-ink-3")}>
        {category.id === "Profile" ? <ProfileNavMark /> : <AppIcon name={category.icon} size={16} strokeWidth={1.5} />}
      </span>
      <span className="min-w-0 flex-1 truncate">{title}</span>
    </button>
  )
}

function ProfileNavMark() {
  const profile = useProfileIdentity()
  return <ProfileMark name={profile.name} colour={profile.colour} pictureUrl={profile.pictureUrl} size={16} />
}
