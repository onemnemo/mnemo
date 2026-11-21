import { useEffect, useRef } from "react"
import { create } from "zustand"

/** What the last crumb needs to turn into a field: the page publishes it, the bar draws it. */
export interface TitleEdit {
  editing: boolean
  /** Names the field and the button that opens it. */
  label: string
  onStart: () => void
  /** `refocus` is false when the field lost focus because the user went somewhere else. */
  onCommit: (value: string, refocus: boolean) => void
  onCancel: (refocus: boolean) => void
}

const useTitleStore = create<{ edit: TitleEdit | null; setEdit: (edit: TitleEdit | null) => void }>((set) => ({
  edit: null,
  setEdit: (edit) => set({ edit }),
}))

export function useTitleEdit(): TitleEdit | null {
  return useTitleStore((state) => state.edit)
}

/** Lets the last crumb be renamed in place for as long as the calling page is mounted. */
export function usePublishTitleEdit({ editing, label, onStart, onCommit, onCancel }: TitleEdit): void {
  const live = useRef({ onStart, onCommit, onCancel })
  live.current = { onStart, onCommit, onCancel }

  useEffect(() => {
    useTitleStore.getState().setEdit({
      editing,
      label,
      onStart: () => live.current.onStart(),
      onCommit: (value, refocus) => live.current.onCommit(value, refocus),
      onCancel: (refocus) => live.current.onCancel(refocus),
    })
  }, [editing, label])

  useEffect(() => () => useTitleStore.getState().setEdit(null), [])
}
