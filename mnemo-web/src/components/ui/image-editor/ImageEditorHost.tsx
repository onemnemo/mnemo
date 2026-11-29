import { ImageEditorDialog } from "./ImageEditorDialog"
import { useImageEditorStore } from "./store"

export function ImageEditorHost() {
  const request = useImageEditorStore((state) => state.pending)
  const settle = useImageEditorStore((state) => state.settle)

  if (!request) return null

  return (
    // No settle on unmount since StrictMode's first cleanup pass would close the dialog in dev.
    <ImageEditorDialog
      key={request.id}
      request={request}
      onSettle={(result) => {
        settle(request.id, result)
      }}
    />
  )
}
