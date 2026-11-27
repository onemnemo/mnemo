import { useCallback } from "react"

import { navigate } from "@/app/router"
import { useCreateNote } from "@/notes/api"

/** Creates an untitled note, in a folder when given one, and opens it. */
export function useNewPage(): (folderId?: string | null) => Promise<void> {
  const { mutateAsync } = useCreateNote()
  return useCallback(
    async (folderId) => {
      const created = await mutateAsync({ folderId })
      navigate("notes", created.id)
    },
    [mutateAsync],
  )
}
