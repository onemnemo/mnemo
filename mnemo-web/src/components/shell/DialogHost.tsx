import { Dialog } from "radix-ui"
import { useEffect, useState } from "react"

import { Button } from "@/components/ui/button"
import { DIALOG_WIDTH_CLASS } from "@/components/ui/dialog-size"
import { useModalOpen } from "@/lib/modal-open"
import { useDialogStore } from "@/stores/dialog"

import { getTopLayer } from "./top-layer"

export function DialogHost() {
  const request = useDialogStore((s) => s.queue[0])
  const settle = useDialogStore((s) => s.settle)
  const [value, setValue] = useState("")

  useEffect(() => {
    if (request?.kind === "input") setValue(request.defaultValue)
  }, [request])

  const open = request != null
  useModalOpen(open)

  function cancel() {
    if (request) settle(request.id, request.kind === "confirm" ? false : null)
  }

  // Escape or a press outside is not the cancel button: a dialog with two choices treats it as neither.
  function dismiss() {
    if (request) settle(request.id, null)
  }

  function accept() {
    if (!request) return
    settle(request.id, request.kind === "confirm" ? true : value)
  }

  return (
    <Dialog.Root open={open} onOpenChange={(next) => !next && dismiss()}>
      <Dialog.Portal container={getTopLayer()}>
        <Dialog.Overlay className="animate-scrim-in fixed inset-0 z-50 bg-scrim" />
        <Dialog.Content
          data-app-dialog=""
          {...(request?.message ? {} : { "aria-describedby": undefined })}
          className={`animate-dialog-in fixed left-1/2 top-1/2 z-50 ${DIALOG_WIDTH_CLASS.sm} -translate-x-1/2 -translate-y-1/2 rounded-dialog bg-surface-float p-5 shadow-pop focus:outline-none`}
        >
          {request && (
            <>
              <Dialog.Title className="text-heading-6 font-semibold text-foreground">{request.title}</Dialog.Title>
              {request.message && (
                <Dialog.Description className="mt-1 text-body-small text-muted-foreground">
                  {request.message}
                </Dialog.Description>
              )}

              {request.kind === "input" && (
                <input
                  autoFocus
                  value={value}
                  onChange={(e) => setValue(e.target.value)}
                  placeholder={request.placeholder}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") accept()
                  }}
                  className="mt-3 w-full rounded-md border bg-[var(--text-control-background)] px-3 py-2 text-body-small text-foreground placeholder:text-[var(--text-control-placeholder-foreground)] focus:border-[var(--line)] focus:outline-none"
                />
              )}

              {/* Keyed so a queued request mounts fresh buttons and its initial focus applies. */}
              <div key={request.id} className="mt-5 flex justify-end gap-2">
                <Button
                  variant="ghost"
                  autoFocus={request.kind === "confirm" && request.initialFocus === "cancel"}
                  onClick={cancel}
                >
                  {request.cancelLabel}
                </Button>
                <Button
                  variant={request.kind === "confirm" && request.destructive ? "danger" : "solid"}
                  autoFocus={request.kind === "confirm" && request.initialFocus !== "cancel"}
                  onClick={accept}
                >
                  {request.confirmLabel}
                </Button>
              </div>
            </>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
