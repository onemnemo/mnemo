import { useState } from "react"

import { AppIcon } from "@/components/icon/AppIcon"
import {
  Menu,
  MenuCheckItem,
  MenuContent,
  MenuItem,
  MenuTrigger,
} from "@/components/ui/menu"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { useT } from "@/i18n/useT"
import { useIdleReady } from "@/lib/useIdleReady"
import { cn } from "@/lib/utils"
import { openSettings } from "@/settings/dialog-store"
import { useUpdateStore } from "@/updates/store"

import { useArchive, useArchiveRead, useInboxEvents, useInboxQuery, useMarkAllRead, useMarkRead } from "./api"
import { agoLabel, badgeOf, describeItem, splitByRead } from "./model"
import { OPEN_UPDATES_ACTION, RESTART_ACTION, type InboxItem, type InboxView } from "./types"

const HEADER_BUTTON =
  "grid size-6 place-items-center rounded-md text-ink-3 transition-colors hover:bg-frame-active hover:text-ink aria-expanded:bg-frame-active aria-expanded:text-ink"

/**
 * The inbox: an icon in the sidebar header that opens a popover over the page. Never a panel of its
 * own. The icon carries a count of unread items that need action, or a quiet dot when only an
 * update is waiting.
 */
export function InboxButton() {
  useInboxEvents()
  const t = useT()
  const [open, setOpen] = useState(false)
  const unread = useInboxQuery("unread", useIdleReady())
  const badge = badgeOf(unread.data ?? [])
  const unreadCount = (unread.data ?? []).length
  // The count is in the name too, so a screen reader hears it and not only the badge.
  const label = unreadCount > 0 ? t("Inbox", "TitleUnread", { 0: unreadCount }) : t("Inbox", "Title")

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={label}
          title={label}
          className={cn(
            "relative grid size-7 shrink-0 place-items-center rounded-md transition-colors",
            open ? "bg-frame-active text-ink" : "text-ink-icon hover:bg-frame-hover hover:text-ink-2",
          )}
          style={{ transitionDuration: "var(--duration-fast)" }}
        >
          <AppIcon name="inbox" size={16} />
          {badge.count > 0 ? (
            <span
              data-testid="inbox-count"
              className="absolute right-px top-0.5 h-[15px] min-w-[15px] rounded-full bg-accent px-1 text-center text-[10px] font-semibold leading-[15px] text-canvas ring-2 ring-frame"
            >
              {badge.count}
            </span>
          ) : badge.dot ? (
            <span
              data-testid="inbox-dot"
              className="absolute right-1 top-1 size-[7px] rounded-full bg-accent ring-2 ring-frame"
            />
          ) : null}
        </button>
      </PopoverTrigger>

      <PopoverContent align="start" className="w-[340px] max-w-[calc(100vw-12px)] rounded-[10px] p-1.5">
        <InboxPanel onClose={() => setOpen(false)} />
      </PopoverContent>
    </Popover>
  )
}

const VIEW_ICON = { all: "inbox", unread: null, archived: "archive" } as const

function InboxPanel({ onClose }: { onClose: () => void }) {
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
                  {t("Inbox", `Filter${choice[0].toUpperCase()}${choice.slice(1)}`)}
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
        <Row key={item.id} item={item} now={now} archived={view === "archived"} onClose={onClose} />
      ))}
      {unread.length > 0 && read.length > 0 ? <div role="separator" className="mx-2 my-1 h-px bg-line" /> : null}
      {read.map((item) => (
        <Row key={item.id} item={item} now={now} archived={false} onClose={onClose} />
      ))}
    </div>
  )
}

function Row({
  item,
  now,
  archived,
  onClose,
}: {
  item: InboxItem
  now: number
  archived: boolean
  onClose: () => void
}) {
  const t = useT()
  const markRead = useMarkRead()
  const archive = useArchive()
  const model = describeItem(item, t)
  const unread = item.readAt === null

  // Clicking the row does what its button says. A row with no button only marks itself read.
  const activate = () => {
    if (item.action === RESTART_ACTION) {
      onClose()
      void useUpdateStore.getState().apply()
      return
    }
    if (item.action === OPEN_UPDATES_ACTION) {
      onClose()
      openSettings("Updates")
      if (unread) markRead.mutate(item.id)
      return
    }
    if (unread) markRead.mutate(item.id)
  }

  return (
    // The row is a container. Its title is the button, so a screen reader reads a list of
    // titles, and a click anywhere else on the row is only a bigger target for the same thing.
    <div
      data-inbox-row=""
      data-unread={unread || undefined}
      onClick={(event) => {
        if (!(event.target as HTMLElement).closest("button")) activate()
      }}
      className="group grid cursor-pointer grid-cols-[16px_minmax(0,1fr)_auto] items-baseline gap-x-2.5 gap-y-px rounded-[7px] px-2 py-[7px] transition-colors hover:bg-frame-hover focus-within:bg-frame-hover"
      style={{ transitionDuration: "var(--duration-instant)" }}
    >
      <span className="self-start pt-0.5 text-ink-3">
        <AppIcon name={model.icon} size={16} />
      </span>
      <button
        type="button"
        onClick={activate}
        className={cn(
          "min-w-0 truncate rounded-sm text-left text-[13px] outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-accent",
          unread ? "font-semibold text-ink" : "font-medium text-ink-2",
        )}
      >
        {model.title}
      </button>

      <span className="flex items-center justify-end">
        <span className="flex items-center gap-1.5 text-[11.5px] text-ink-4 group-hover:hidden group-focus-within:hidden">
          {agoLabel(Date.parse(item.createdAt), now, t)}
          {unread ? <span aria-hidden className="size-1.5 rounded-full bg-accent" /> : null}
        </span>
        <span className="-my-1 -mr-1 hidden gap-0.5 group-hover:flex group-focus-within:flex">
          {unread ? (
            <RowAction
              label={t("Inbox", "MarkRead")}
              icon="check"
              onClick={() => markRead.mutate(item.id)}
            />
          ) : null}
          {archived ? null : (
            <RowAction label={t("Inbox", "Archive")} icon="archive" onClick={() => archive.mutate(item.id)} />
          )}
        </span>
      </span>

      {model.detail ? <span className="col-start-2 truncate text-[12.5px] text-ink-3">{model.detail}</span> : null}

      {model.button ? (
        <span className="col-start-2 mt-[5px] flex gap-1.5">
          <button
            type="button"
            onClick={activate}
            className="rounded-md px-2.5 py-1 text-[12px] font-semibold text-ink-2 shadow-[inset_0_0_0_1px_var(--line)] outline-none hover:bg-frame-active focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-accent"
          >
            {model.button.label}
          </button>
        </span>
      ) : null}
    </div>
  )
}

function RowAction({ label, icon, onClick }: { label: string; icon: string; onClick: () => void }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={(event) => {
        event.stopPropagation()
        onClick()
      }}
      className="grid size-6 place-items-center rounded-md text-ink-3 hover:bg-frame-active hover:text-ink"
    >
      <AppIcon name={icon} size={15} />
    </button>
  )
}
