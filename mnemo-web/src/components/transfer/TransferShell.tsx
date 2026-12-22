import { useEffect, useId, useRef, type ReactNode } from "react"
import { Dialog } from "radix-ui"

import { AppIcon } from "@/components/icon/AppIcon"
import { Button } from "@/components/ui/button"
import { DIALOG_WIDTH_CLASS } from "@/components/ui/dialog-size"
import { IconButton } from "@/components/ui/icon-button"
import { useT } from "@/i18n/useT"
import { isMac } from "@/keybinds/chord"
import { escapeHandler } from "@/lib/composing"
import { usePageCover } from "@/lib/modal"
import { useFocusReturn } from "@/lib/return-focus"
import { cn } from "@/lib/utils"

export type TransferDirection = "import" | "export"

const SHORTCUT_HINT = isMac ? "⌘ ⏎" : "Ctrl ⏎"

export function TransferShell({
  direction,
  both,
  onDirection,
  subtitle,
  busy,
  confirmLabel,
  confirmEnabled,
  confirmClassName,
  leading,
  onConfirm,
  onClose,
  children,
}: {
  direction: TransferDirection
  both: boolean
  onDirection: (direction: TransferDirection) => void
  subtitle?: string
  busy: boolean
  confirmLabel: string
  confirmEnabled: boolean
  confirmClassName?: string
  leading?: ReactNode
  onConfirm: () => void
  onClose: () => void
  children: ReactNode
}) {
  const t = useT()
  const focusReturn = useFocusReturn()
  const common = (key: string) => t("Common", key)
  const title = common(direction === "import" ? "TransferImportTab" : "TransferExportTab")
  const panelId = useId()
  usePageCover(true)

  // Listens on the document since the dialog is not focused when opened from a menu.
  const confirmRef = useRef(onConfirm)
  confirmRef.current = onConfirm
  useEffect(() => {
    if (!confirmEnabled) return
    function onKeyDown(event: KeyboardEvent) {
      if ((isMac ? event.metaKey : event.ctrlKey) && event.key === "Enter") {
        event.preventDefault()
        event.stopPropagation()
        confirmRef.current()
      }
    }
    document.addEventListener("keydown", onKeyDown, true)
    return () => document.removeEventListener("keydown", onKeyDown, true)
  }, [confirmEnabled])

  return (
    <Dialog.Root open onOpenChange={(next) => !next && !busy && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="animate-scrim-in fixed inset-0 z-50 bg-scrim" />
        <Dialog.Content
          {...focusReturn}
          aria-describedby={undefined}
          onEscapeKeyDown={escapeHandler()}
          className={`animate-dialog-in fixed left-1/2 top-1/2 z-50 flex ${DIALOG_WIDTH_CLASS.md} -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-dialog bg-canvas shadow-pop focus:outline-none`}
        >
          {both ? (
            <header className="flex items-center border-b border-line-soft pr-4 pl-3.5">
              <Dialog.Title className="sr-only">{title}</Dialog.Title>
              <div role="tablist" aria-label={common("TransferDirectionLabel")} className="flex flex-1 gap-1 self-stretch">
                {(["import", "export"] as const).map((value) => (
                  <DirectionTab
                    key={value}
                    id={`${panelId}-${value}`}
                    panelId={panelId}
                    selected={direction === value}
                    disabled={busy}
                    onSelect={() => onDirection(value)}
                    onOther={() => onDirection(value === "import" ? "export" : "import")}
                  >
                    {common(value === "import" ? "TransferImportTab" : "TransferExportTab")}
                  </DirectionTab>
                ))}
              </div>
              <CloseButton busy={busy} />
            </header>
          ) : (
            <header className="flex items-start gap-3 py-4 pr-4 pl-6">
              <div className="min-w-0 flex-1">
                <Dialog.Title className="text-[15px] font-semibold tracking-[-0.01em] text-ink">
                  {title}
                </Dialog.Title>
                {subtitle ? <p className="mt-0.5 truncate text-[12.5px] text-ink-3">{subtitle}</p> : null}
              </div>
              <CloseButton busy={busy} className="-mt-1" />
            </header>
          )}

          <div
            id={panelId}
            role={both ? "tabpanel" : undefined}
            aria-labelledby={both ? `${panelId}-${direction}` : undefined}
            className={cn("flex h-[280px] flex-col", !both && "border-t border-line-soft")}
          >
            {children}
          </div>

          <footer className="flex h-[58px] items-center gap-2 border-t border-line-soft bg-canvas-sunken px-4">
            <span aria-live="polite" className="sr-only">
              {busy ? confirmLabel : ""}
            </span>
            {leading}
            <div className="flex-1" />
            <Button variant="ghost" className="h-[34px] px-3.5 font-normal" disabled={busy} onClick={onClose}>
              {common("Cancel")}
            </Button>
            <Button
              className={cn("h-[34px] gap-2.5 pr-2 pl-4", confirmClassName)}
              disabled={!confirmEnabled}
              onClick={onConfirm}
            >
              {busy ? <AppIcon name="loader-circle" size={13} className="animate-spin" /> : null}
              {confirmLabel}
              <kbd className="flex h-5 items-center rounded-sm bg-solid-fg/15 px-1.5 font-sans text-[11px] font-normal text-solid-fg/70">
                {SHORTCUT_HINT}
              </kbd>
            </Button>
          </footer>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}

function CloseButton({ busy, className }: { busy: boolean; className?: string }) {
  const t = useT()
  return (
    <Dialog.Close asChild>
      <IconButton
        icon="common/x"
        iconSize={16}
        label={t("Common", "Close")}
        disabled={busy}
        className={cn("size-8 text-ink-3", className)}
      />
    </Dialog.Close>
  )
}

function DirectionTab({
  id,
  panelId,
  selected,
  disabled,
  onSelect,
  onOther,
  children,
}: {
  id: string
  panelId: string
  selected: boolean
  disabled: boolean
  onSelect: () => void
  onOther: () => void
  children: string
}) {
  return (
    <button
      id={id}
      type="button"
      role="tab"
      aria-selected={selected}
      aria-controls={panelId}
      tabIndex={selected ? 0 : -1}
      disabled={disabled}
      onClick={onSelect}
      onKeyDown={(event) => {
        if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return
        event.preventDefault()
        onOther()
        const sibling = event.currentTarget.parentElement?.querySelector<HTMLElement>('[role="tab"]:not([aria-selected="true"])')
        sibling?.focus()
      }}
      className={cn(
        "h-12 px-2.5 text-[14px] transition-colors disabled:opacity-50",
        selected
          ? "font-semibold text-ink shadow-[inset_0_-2px_0_var(--solid)]"
          : "text-ink-2 hover:text-ink",
      )}
    >
      {children}
    </button>
  )
}
