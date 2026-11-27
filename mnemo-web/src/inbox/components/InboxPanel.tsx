import { useState } from "react"

import { AppIcon } from "@/components/icon/AppIcon"
import { Menu, MenuCheckItem, MenuContent, MenuItem, MenuTrigger } from "@/components/ui/menu"
import { useT } from "@/i18n/useT"
import { cn } from "@/lib/utils"

import { useArchiveRead, useInboxQuery, useMarkAllRead } from "../api"
import { splitByRead } from "../model"
import type { InboxItem, InboxView } from "../types"
import { InboxRow } from "./InboxRow"

const HEADER_BUTTON =
  "grid size-6 place-items-center rounded-md text-ink-3 transition-colors hover:bg-frame-active hover:text-ink aria-expanded:bg-frame-active aria-expanded:text-ink"

const VIEW_ICON = { all: "inbox", unread: null, archived: "archive" } as const
const VIEW_LABEL = { all: "FilterAll", unread: "FilterUnread", archived: "FilterArchived" } as const

export function InboxPanel({ onClose }: { onClose: () => void }) {
  const t = useT()
  const [view, setView] = useState<InboxView>("all")
  const items = useInboxQuery(view)
  const markAllRead = useMarkAllRead()
  const archiveRead = useArchiveRead()
  const list = items.data ?? []
  const filtered = view !== "all"

  return (
    <div className="flex max-h-[min(540px,72vh)] flex-col">
      <header className="flex shrink-0 items-center px-2 pb-2 pt-1.5 text-[13.5px] font-semibold text-ink">
        <span className="flex-1">{t("Inbox", "Title")}</span>
        <span className="flex gap-0.5">
          <Menu>
            <MenuTrigger asChild>
              <button
                type="button"
                aria-label={t("Inbox", "Filter")}
                title={t("Inbox", "Filter")}
                className={cn(HEADER_BUTTON, filtered && "bg-frame-active text-ink")}
              >
                <AppIcon name="list-filter" size={15} />
              </button>
            </MenuTrigger>
            <MenuContent align="end" className="w-[200px]">
              {(["all", "unread", "archived"] as const).map((choice) => (
                <MenuCheckItem
                  key={choice}
                  checked={view === choice}
                  onSelect={() => setView(choice)}
                  icon={VIEW_ICON[choice] ?? undefined}
                  leading={choice === "unread" ? <span aria-hidden className="size-[7px] rounded-full bg-accent" /> : undefined}
                >
                  {t("Inbox", VIEW_LABEL[choice])}
                </MenuCheckItem>
              ))}
            </MenuContent>
          </Menu>

          <Menu>
            <MenuTrigger asChild>
              <button type="button" aria-label={t("Inbox", "More")} title={t("Inbox", "More")} className={HEADER_BUTTON}>
                <AppIcon name="ellipsis" size={15} />
              </button>
            </MenuTrigger>
            <MenuContent align="end" className="w-[230px]">
              <MenuItem icon="check-check" onSelect={() => markAllRead.mutate()}>
                {t("Inbox", "MarkAllRead")}
              </MenuItem>
              <MenuItem icon="archive" onSelect={() => archiveRead.mutate()}>
                {t("Inbox", "ArchiveAllRead")}
              </MenuItem>
            </MenuContent>
          </Menu>
        </span>
      </header>

      {list.length === 0 ? (
        <Empty />
      ) : (
        <InboxList items={list} view={view} onClose={onClose} />
      )}
    </div>
  )
}

function Empty() {
  const t = useT()
  return (
    <div className="grid justify-items-center gap-2 px-2 pb-[26px] pt-[22px] text-[13px] text-ink-3">
      <AppIcon name="inbox" size={26} strokeWidth={1.5} className="text-ink-4" />
      {t("Inbox", "Empty")}
    </div>
  )
}

function InboxList({ items, view, onClose }: { items: InboxItem[]; view: InboxView; onClose: () => void }) {
  // Read once per render, so every row in one paint agrees about what now is.
  const now = Date.now()
  // Archived and unread lists are one group. Only the all view draws the hairline between
  // what waits and what has been read.
  const { unread, read } = view === "all" ? splitByRead(items) : { unread: items, read: [] as InboxItem[] }

  return (
    <div className="scroll-thin min-h-0 flex-1 overflow-y-auto">
      {unread.map((item) => (
        <InboxRow key={item.id} item={item} now={now} archived={view === "archived"} onClose={onClose} />
      ))}
      {unread.length > 0 && read.length > 0 ? <div role="separator" className="mx-2 my-1 h-px bg-line" /> : null}
      {read.map((item) => (
        <InboxRow key={item.id} item={item} now={now} archived={false} onClose={onClose} />
      ))}
    </div>
  )
}
