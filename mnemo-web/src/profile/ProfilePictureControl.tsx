import { AppIcon } from "@/components/icon/AppIcon"
import { Button } from "@/components/ui/button"
import { useT } from "@/i18n/useT"
import { useSettingsStore } from "@/settings/store"

import { isCustomProfilePicture } from "./assets"
import { ProfileMark } from "./ProfileMark"
import { PROFILE_PICTURE_TYPES, useProfilePictureUpload } from "./useProfilePictureUpload"
import { useProfileIdentity } from "./useProfileIdentity"

export function ProfilePictureControl() {
  const t = useT()
  const profile = useProfileIdentity()
  const setValue = useSettingsStore((state) => state.setValue)
  const upload = useProfilePictureUpload()
  const hasPicture = isCustomProfilePicture(profile.storedPicture)

  return (
    <div>
      <div className="flex items-center gap-2">
        <ProfileMark name={profile.name} colour={profile.colour} pictureUrl={profile.pictureUrl} size={44} />

        <Button
          variant="outline"
          size="sm"
          disabled={upload.uploading}
          icon={
            <AppIcon
              name={upload.uploading ? "loader-circle" : "image-plus"}
              size={14}
              strokeWidth={1.7}
              className={upload.uploading ? "animate-spin" : undefined}
            />
          }
          onClick={upload.choose}
        >
          {t("Settings", hasPicture ? "ProfilePictureChange" : "ProfilePictureAdd")}
        </Button>

        {hasPicture ? (
          <Button variant="ghost" size="sm" onClick={() => void setValue("User.ProfilePicture", "")}>
            {t("Settings", "ProfilePictureRemove")}
          </Button>
        ) : null}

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

      {upload.problem ? <p className="mt-2 text-[12.5px] text-danger">{t("Settings", upload.problem)}</p> : null}
    </div>
  )
}
