import { create } from "zustand"

import type { ImageCrop } from "./geometry"

export interface ImageEditRequest {
  /** Asset bytes need the API bearer token that a bare img cannot attach so pass a blob or data url. The dialog never revokes a url it was handed. */
  src?: string
  crop?: ImageCrop | null
  aspect?: number
  /** Already translated because the dialog holds no copy of its own. */
  title: string
  confirm?: string
}

export interface ImageEditResult {
  file: File | null
  crop: ImageCrop
}

interface PendingEdit extends ImageEditRequest {
  id: string
  resolve: (result: ImageEditResult | null) => void
}

interface ImageEditorState {
  pending: PendingEdit | null
  open: (request: ImageEditRequest) => Promise<ImageEditResult | null>
  settle: (id: string, result: ImageEditResult | null) => void
}

// This is not an effect cleanup since StrictMode remounts the dialog and a revoke there would kill the live url.
let owned: string[] = []

export function ownSourceUrl(file: File): string {
  const url = URL.createObjectURL(file)
  owned.push(url)
  return url
}

function releaseOwned(): void {
  for (const url of owned) URL.revokeObjectURL(url)
  owned = []
}

let nextId = 0

export const useImageEditorStore = create<ImageEditorState>((set, get) => ({
  pending: null,
  open: (request) =>
    new Promise<ImageEditResult | null>((resolve) => {
      // The open request stays like the browser's own confirm.
      if (get().pending) {
        resolve(null)
        return
      }
      nextId += 1
      set({ pending: { ...request, id: String(nextId), resolve } })
    }),
  settle: (id, result) => {
    const request = get().pending
    if (!request || request.id !== id) return
    set({ pending: null })
    releaseOwned()
    request.resolve(result)
  },
}))

export function editImage(request: ImageEditRequest): Promise<ImageEditResult | null> {
  return useImageEditorStore.getState().open(request)
}
