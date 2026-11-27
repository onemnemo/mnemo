import { useState } from "react"

import { AppIcon } from "@/components/icon/AppIcon"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { useT } from "@/i18n/useT"
import { useIdleReady } from "@/lib/useIdleReady"
import { cn } from "@/lib/utils"

import { useInboxEvents, useInboxQuery } from "./api"
import { InboxPanel } from "./components/InboxPanel"
import { badgeOf } from "./model"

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
