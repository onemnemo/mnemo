import { ProfilePictureControl } from "@/profile/ProfilePictureControl"

import { SettingRowShell } from "../SettingRowShell"

export function ProfilePictureRow({
  title,
  description,
}: {
  title: string
  description?: string
}) {
  return (
    <SettingRowShell title={title} description={description} align="start">
      <ProfilePictureControl />
    </SettingRowShell>
  )
}
