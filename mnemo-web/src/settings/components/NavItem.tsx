import { AppIcon } from "@/components/icon/AppIcon"
import { useT } from "@/i18n/useT"
import { cn } from "@/lib/utils"
import { ProfileMark } from "@/profile/ProfileMark"
import { useProfileIdentity } from "@/profile/useProfileIdentity"

import type { SettingsCategory } from "../types"

/** Reads the profile only for the Profile item, so the other items do not re-render with it. */
function ProfileNavMark() {
  const profile = useProfileIdentity()
  return <ProfileMark name={profile.name} colour={profile.colour} pictureUrl={profile.pictureUrl} size={16} />
}

/** One category in the rail. */
export function NavItem({
  category,
  selected,
  onSelect,
}: {
  category: SettingsCategory
  selected: boolean
  onSelect: () => void
}) {
  const t = useT()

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
        {category.id === "Profile" ? (
          <ProfileNavMark />
        ) : (
          <AppIcon name={category.icon} size={16} strokeWidth={1.5} />
        )}
      </span>
      <span className="min-w-0 flex-1 truncate">{t("Settings", category.title)}</span>
    </button>
  )
}
