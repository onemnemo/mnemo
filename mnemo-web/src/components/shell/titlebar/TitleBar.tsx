import { warmTabRoute } from "@/app/prefetch"
import { canCloseTabs, canStep } from "@/app/tabs/model"
import { tabs, useTabs } from "@/app/tabs/store"
import { useTabItems } from "@/app/tabs/useTabItems"
import { itemOfRoute } from "@/app/tabs/route"
import { TrafficLights } from "@/components/shell/chrome/TrafficLights"
import { WindowControls } from "@/components/shell/chrome/WindowControls"
import { TabStrip, type StripTab } from "@/components/shell/titlebar/TabStrip"
import { FrameButton } from "@/components/shell/topbar/FrameButton"
import { useNewPage } from "@/components/shell/useNewPage"
import { useT } from "@/i18n/useT"
import { InboxButton } from "@/inbox/InboxButton"
import { useShortcutChord } from "@/keybinds/store"
import { onTitlebarPointerDown } from "@/lib/window"
import { openNoteInPeek } from "@/peek/store"

const TITLE_BUTTON = "size-7 rounded-md text-ink-3 hover:bg-frame-active disabled:opacity-40 disabled:hover:bg-transparent"

interface TitleBarProps {
  collapsed: boolean
  onExpand: () => void
}

/** The window's title bar and its drag surface, where the open pages live. */
export function TitleBar({ collapsed, onExpand }: TitleBarProps) {
  const t = useT()
  const { items, activeKey } = useTabItems()
  const newPage = useNewPage()
  const canBack = useTabs((state) => canStep(state, -1))
  const canForward = useTabs((state) => canStep(state, 1))
  const canClose = useTabs(canCloseTabs)

  const newTabChord = useShortcutChord("tabs.new")
  const backChord = useShortcutChord("tabs.back")
  const forwardChord = useShortcutChord("tabs.forward")

  const warmTab = (id: string) => {
    if (id === useTabs.getState().activeKey) return
    const item = items.find((candidate) => candidate.id === id)
    if (item) warmTabRoute(item.route)
  }

  const strip: StripTab[] = items.map((item) => {
    const entity = itemOfRoute(item.route)
    return {
      id: item.id,
      title: item.title,
      icon: item.icon,
      emoji: item.emoji,
      parents: item.parents,
      peekNoteId: entity?.kind === "note" ? entity.id : undefined,
    }
  })

  return (
    <header
      onPointerDown={onTitlebarPointerDown}
      className="drag-region flex shrink-0 items-stretch bg-frame pl-2"
      style={{ height: "var(--topbar-h)" }}
    >
      {collapsed ? <TrafficLights /> : null}

      {/* Quieter and tighter than the frame buttons on the right: these stand in for the
          sidebar that is folded away, so they read as part of the sidebar. */}
      {collapsed && (
        <div className="mr-1 flex items-center gap-0.5">
          <FrameButton
            icon="panel-left"
            label={t("Sidebar", "ExpandSidebar")}
            onClick={onExpand}
            strokeWidth={1.6}
            className={TITLE_BUTTON}
          />
          <InboxButton />
          <FrameButton
            icon="notes/compose"
            label={t("Sidebar", "NewPage")}
            onClick={() => void newPage()}
            strokeWidth={1.6}
            className={TITLE_BUTTON}
          />
        </div>
      )}

      <div className="flex items-center gap-0.5">
        <FrameButton
          icon="chevron-left"
          label={t("Topbar", "Back")}
          chord={backChord}
          disabled={!canBack}
          onClick={tabs.back}
          className={TITLE_BUTTON}
        />
        <FrameButton
          icon="chevron-right"
          label={t("Topbar", "Forward")}
          chord={forwardChord}
          disabled={!canForward}
          onClick={tabs.forward}
          className={TITLE_BUTTON}
        />
      </div>

      <TabStrip
        tabs={strip}
        activeId={activeKey}
        canClose={canClose}
        onSelect={tabs.activate}
        onClose={tabs.close}
        onCloseScope={tabs.closeScope}
        onReorder={tabs.move}
        onAdd={tabs.openNew}
        addChord={newTabChord}
        onOpenInPeek={openNoteInPeek}
        onWarm={warmTab}
      />

      {/* A direct child of the header so it can stretch to the full bar height. */}
      <WindowControls />
    </header>
  )
}
