import { apiFetch } from "@/api/client"
import type { MindmapTransferUploadDto, NoteTransferUploadDto, TransferUploadDto } from "@/api/types"

export interface PackageUploadDto {
  uploadId: string
  fileName: string
  sizeBytes: number
}

/** Stages a .mnemo once. Each module then reads its own part with its describe route. */
export function stagePackage(file: File): Promise<PackageUploadDto> {
  const form = new FormData()
  form.append("file", file)
  return apiFetch<PackageUploadDto>("/transfer/packages", { method: "POST", body: form })
}

const describe = <T>(module: string, uploadId: string) =>
  apiFetch<T>(`/${module}/transfer/uploads/${encodeURIComponent(uploadId)}/describe`, { method: "POST" })

export const describeNoteUpload = (uploadId: string) => describe<NoteTransferUploadDto>("notes", uploadId)
export const describeCardsUpload = (uploadId: string) => describe<TransferUploadDto>("flashcards", uploadId)
export const describeMapUpload = (uploadId: string) => describe<MindmapTransferUploadDto>("mindmaps", uploadId)
