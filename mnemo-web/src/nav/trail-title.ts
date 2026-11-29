import { useEffect, useRef } from "react"
import { create } from "zustand"

export interface TitleEdit {
  editing: boolean
  label: string
  onStart: () => void
  // refocus is false when focus left for somewhere else.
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
