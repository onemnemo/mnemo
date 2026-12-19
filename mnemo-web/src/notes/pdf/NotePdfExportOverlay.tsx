import { Modal } from "@/components/ui/modal"
import { Skeleton } from "@/components/ui/skeleton"
import { useT } from "@/i18n/useT"
import { lazyView } from "@/lib/lazy-view"

import { useNotePdf } from "./store"

const NotePdfExport = lazyView(() => import("./NotePdfExport").then((m) => m.NotePdfExport), NotePdfExportShell)

export function NotePdfExportOverlay() {
  const target = useNotePdf((state) => state.target)
  const close = useNotePdf((state) => state.close)

  if (!target) return null
  // Keyed so each open starts from the defaults.
  return <NotePdfExport key={target.noteId} target={target} onClose={close} />
}

// The same dialog and layout as the export view, with blocks where its controls load.
function NotePdfExportShell() {
  const t = useT()
  const close = useNotePdf((state) => state.close)

  return (
    <Modal
      open
      onClose={close}
      size="xl"
      divided
      maxHeight="min(820px, 92vh)"
      className="h-[min(820px,92vh)]"
      title={t("Notes", "PdfExportTitle")}
      closeLabel={t("Common", "Close")}
      footer={
        <>
          <Skeleton className="h-8 w-[220px]" />
          <Skeleton className="h-8 w-28" />
        </>
      }
    >
      <div className="flex w-[330px] shrink-0 flex-col gap-3 px-5 pt-3">
        <Skeleton className="h-8 w-full" />
        <Skeleton className="h-8 w-full" />
        <Skeleton className="h-8 w-full" />
      </div>
      <div className="min-w-0 flex-1 border-l border-line-soft bg-[var(--well)]" />
    </Modal>
  )
}
