import { navigate } from "@/app/router"
import { useCreateNote } from "@/notes/api"

/** Creates an untitled note and opens it. Shared by the sidebar and the collapsed title bar. */
export function useNewPage(): () => Promise<void> {
  const createNote = useCreateNote()
  return async () => {
    const created = await createNote.mutateAsync({})
    if (created && typeof created === "object" && "id" in created) navigate("notes", String(created.id))
  }
}
