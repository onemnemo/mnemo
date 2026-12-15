import { useRef, useState } from "react"

import { useSettingsStore } from "@/settings/store"

import { profilePictureUploadProblem, uploadProfilePicture } from "./assets"

export const PROFILE_PICTURE_TYPES = "image/png,image/jpeg,image/gif,image/webp,image/bmp"

export function useProfilePictureUpload() {
  const setValue = useSettingsStore((state) => state.setValue)
  const input = useRef<HTMLInputElement>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [uploading, setUploading] = useState(false)

  async function accept(file: File | undefined) {
    if (!file) return

    const rejection = profilePictureUploadProblem(file)
    if (rejection) {
      setProblem(rejection)
      return
    }

    setProblem(null)
    setUploading(true)
    try {
      await setValue("User.ProfilePicture", await uploadProfilePicture(file))
    } catch {
      setProblem("ProfilePictureUploadFailed")
    } finally {
      setUploading(false)
    }
  }

  return {
    input,
    problem,
    uploading,
    choose: () => input.current?.click(),
    accept,
  }
}
