import { AppIcon } from "@/components/icon/AppIcon"
import { Tooltip } from "@/components/ui/tooltip"
import { useT } from "@/i18n/useT"
import { ProfileMark } from "@/profile/ProfileMark"
import { useProfileIdentity } from "@/profile/useProfileIdentity"
import { openSettings } from "@/settings/dialog-store"

/**
 * The single home for identity: the mark and name from settings, with the way into settings at the
 * row's end. Onboarding shows up here immediately.
 */
export function ProfileRow() {
  const t = useT()
  const label = t("Topbar", "ProfileTooltip")
  const profile = useProfileIdentity()

  return (
    <div className="mt-1.5 flex h-[38px] items-center gap-2.5 rounded-md pl-2 pr-1">
      <ProfileMark name={profile.name} colour={profile.colour} pictureUrl={profile.pictureUrl} size={22} />
      <b className="min-w-0 flex-1 truncate text-[14px] font-semibold text-ink">{profile.name || label}</b>
      <Tooltip label={label} side="top">
        <button
          type="button"
          onClick={() => openSettings()}
          aria-label={label}
          className="grid size-7 place-items-center rounded-md text-ink-3 transition-colors hover:bg-frame-active hover:text-ink"
          style={{ transitionDuration: "var(--duration-fast)" }}
        >
          <AppIcon name="settings" size={16} />
        </button>
      </Tooltip>
    </div>
  )
}
