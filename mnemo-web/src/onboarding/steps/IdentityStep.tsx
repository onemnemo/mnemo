import { useEffect, useRef } from "react"

import { useT } from "@/i18n/useT"
import { ProfileColourPicker } from "@/profile/ProfileColourPicker"
import { ProfileMark } from "@/profile/ProfileMark"
import { ProfilePictureControl } from "@/profile/ProfilePictureControl"
import { useProfileIdentity } from "@/profile/useProfileIdentity"
import { useSettingsStore } from "@/settings/store"

import { Head } from "./kit"

// The name commits on leaving the step so a half typed word is never saved.
export function IdentityStep({
  name,
  onNameChange,
  onSubmit,
}: {
  name: string
  onNameChange: (next: string) => void
  onSubmit: () => void
}) {
  const t = useT()
  const field = useRef<HTMLInputElement>(null)
  const { colour, pictureUrl } = useProfileIdentity()
  const setValue = useSettingsStore((state) => state.setValue)

  useEffect(() => field.current?.focus(), [])

  return (
    <>
      <Head title={t("Onboarding", "NameTitle")} />

      <div className="flex items-center gap-4">
        <ProfileMark name={name} colour={colour} pictureUrl={pictureUrl} size={56} />
        <label htmlFor="onboarding-name" className="sr-only">
          {t("Onboarding", "NameLabel")}
        </label>
        <input
          id="onboarding-name"
          ref={field}
          value={name}
          onChange={(e) => onNameChange(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && onSubmit()}
          placeholder={t("Onboarding", "YouPlaceholder")}
          className="h-11 min-w-0 max-w-[380px] flex-1 rounded-xl bg-transparent px-4 text-[15px] font-medium text-ink shadow-[0_0_0_1px_var(--line)] outline-none placeholder:font-normal placeholder:text-ink-3 focus:shadow-[0_0_0_1.5px_var(--solid)]"
        />
      </div>

      <div className="ml-[72px] mt-5 flex flex-wrap items-center gap-x-5 gap-y-3">
        <div role="group" aria-label={t("Settings", "ProfileColour")}>
          <ProfileColourPicker
            value={colour}
            size="sm"
            onChange={(value) => void setValue("User.ProfileColour", value)}
          />
        </div>
        <ProfilePictureControl name={name} showMark={false} />
      </div>
    </>
  )
}
