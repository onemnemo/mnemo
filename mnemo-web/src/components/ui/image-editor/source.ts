// Same two rules as the note asset endpoint so an unstorable file is refused early.

export const ACCEPTED_IMAGE_TYPES = "image/png,image/jpeg,image/gif,image/webp,image/bmp"

const ACCEPTED = new Set(ACCEPTED_IMAGE_TYPES.split(","))

export const MAX_IMAGE_BYTES = 20 * 1024 * 1024

export function imageFileProblem(file: { type: string; size: number }): string | null {
  if (!ACCEPTED.has(file.type)) return "ImageEditorUnsupported"
  if (file.size > MAX_IMAGE_BYTES) return "ImageEditorTooLarge"
  return null
}

// Falls back to the first file of any kind so a wrong one is named rather than ignored.
export function firstImageFile(files: FileList | readonly File[] | null | undefined): File | null {
  const list = files ? Array.from(files) : []
  return list.find((file) => ACCEPTED.has(file.type)) ?? list[0] ?? null
}
