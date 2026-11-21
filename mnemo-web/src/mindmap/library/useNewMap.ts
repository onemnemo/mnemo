import { useCallback } from "react"

import { describeError } from "@/api/error-copy"
import { navigate } from "@/app/router"
import { useT } from "@/i18n/useT"
import { toast } from "@/stores/toast"

import { useCreateMindmap } from "../api"
import { markFresh } from "../page/fresh"

// Shared by every entry point, so a second press while one map is being made makes no second map.
let inFlight = false

/** Makes a map at once with the default style in the given folder, then opens it ready to name. */
export function useNewMap(): { newMap: (folderId: string | null) => Promise<void>; pending: boolean } {
  const t = useT()
  const { mutateAsync, isPending } = useCreateMindmap()
  const newMap = useCallback(
    async (folderId: string | null) => {
      if (inFlight) return
      inFlight = true
      try {
        const made = await mutateAsync({ title: t("Mindmap", "UntitledMap"), folderId })
        markFresh(made.id)
        navigate("mindmap", made.id)
      } catch (error) {
        toast.warning(t("Mindmap", "CreateFailed"), { description: describeError(t, error) })
      } finally {
        inFlight = false
      }
    },
    [mutateAsync, t],
  )
  return { newMap, pending: isPending }
}
