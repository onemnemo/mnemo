import { FrameButton } from "@/components/shell/topbar/FrameButton"
import { useT } from "@/i18n/useT"

import { usePeekStore } from "./store"

const BUTTON_CLASS = "size-7 rounded-[7px] text-ink-3"

export function PeekHeader({ onOpenFull }: { onOpenFull?: () => void }) {
  const t = useT()
  const docked = usePeekStore((s) => s.placement) === "docked"

  return (
    <header className="flex h-11 shrink-0 items-center gap-0.5 pr-2.5 pl-3">
      <FrameButton
        icon="chevrons-right"
        label={t("App", "PeekFold")}
        onClick={() => usePeekStore.getState().toggleCollapsed()}
        className={BUTTON_CLASS}
      />
      {onOpenFull ? (
        <FrameButton icon="maximize-2" label={t("App", "PeekOpenFull")} onClick={onOpenFull} className={BUTTON_CLASS} />
      ) : null}
      <span className="flex-1" />
      <FrameButton
        icon="panel-right"
        label={docked ? t("App", "PeekFloat") : t("App", "PeekDock")}
        pressed={docked}
        onClick={() => usePeekStore.getState().setPlacement(docked ? "overlay" : "docked")}
        className={BUTTON_CLASS}
      />
      <FrameButton
        icon="x"
        label={t("Common", "Close")}
        onClick={() => usePeekStore.getState().closePeek()}
        className={BUTTON_CLASS}
      />
    </header>
  )
}
