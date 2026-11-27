import { AppIcon } from "@/components/icon/AppIcon"
import { useT } from "@/i18n/useT"
import { cn } from "@/lib/utils"
import { openSettings } from "@/settings/dialog-store"
import { useUpdateStore } from "@/updates/store"

import { useArchive, useMarkRead } from "../api"
import { agoLabel, describeItem } from "../model"
import { OPEN_UPDATES_ACTION, RESTART_ACTION, type InboxItem } from "../types"

const FOCUS_OUTSET =
  "outline-none focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-offset-2 focus-visible:outline-accent"

export function InboxRow({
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
          "min-w-0 truncate rounded-sm text-left text-[13px]",
          FOCUS_OUTSET,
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
            className={cn(
              "rounded-md px-2.5 py-1 text-[12px] font-semibold text-ink-2 shadow-[inset_0_0_0_1px_var(--line)] hover:bg-frame-active",
              FOCUS_OUTSET,
            )}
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
