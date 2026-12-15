import { useEffect, useRef } from "react"

import { AppIcon } from "@/components/icon/AppIcon"
import { FOCUS } from "@/components/ui/interaction"
import { useT } from "@/i18n/useT"
import { cn } from "@/lib/utils"
import { isCustomProfilePicture } from "@/profile/assets"
import { ProfileMark } from "@/profile/ProfileMark"
import { useProfileIdentity } from "@/profile/useProfileIdentity"
import { PROFILE_PICTURE_TYPES, useProfilePictureUpload } from "@/profile/useProfilePictureUpload"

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
  const { colour, pictureUrl, storedPicture } = useProfileIdentity()
  const upload = useProfilePictureUpload()
  const pictureLabel = t("Settings", isCustomProfilePicture(storedPicture) ? "ProfilePictureChange" : "ProfilePictureAdd")

  useEffect(() => field.current?.focus(), [])

  return (
    <div className="flex w-full flex-col items-center">
      <Head title={t("Onboarding", "NameTitle")} />

      <div className="relative mb-6 mt-[30px] size-[76px]">
        <ProfileMark name={name} colour={colour} pictureUrl={pictureUrl} size={76} />
        <button
          type="button"
          aria-label={pictureLabel}
          title={pictureLabel}
          disabled={upload.uploading}
          onClick={upload.choose}
          className={cn(
            "absolute -bottom-0.5 -right-1 grid size-[30px] place-items-center rounded-full bg-canvas text-ink-2 shadow-[inset_0_0_0_1px_var(--line)] transition-colors duration-[var(--duration-fast)] hover:text-ink",
            FOCUS,
          )}
        >
          <AppIcon
            name={upload.uploading ? "loader-circle" : "camera"}
            size={15}
            strokeWidth={1.75}
            className={upload.uploading ? "animate-spin" : undefined}
          />
        </button>
        <input
          ref={upload.input}
          type="file"
          accept={PROFILE_PICTURE_TYPES}
          hidden
          onChange={(event) => {
            void upload.accept(event.target.files?.[0])
            event.target.value = ""
          }}
        />
      </div>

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
        className="h-11 w-[340px] max-w-full rounded-[10px] bg-transparent px-3.5 text-[15px] font-medium text-ink shadow-[inset_0_0_0_1px_var(--line)] outline-none transition-shadow duration-[var(--duration-fast)] placeholder:font-normal placeholder:text-ink-3 focus:shadow-[inset_0_0_0_1.5px_var(--ink)]"
      />

      {upload.problem ? <p className="mb-0 mt-2.5 text-[12.5px] text-danger">{t("Settings", upload.problem)}</p> : null}
    </div>
  )
}
