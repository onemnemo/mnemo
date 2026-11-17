import { Fragment } from "react"

import { AppIcon } from "@/components/icon/AppIcon"
import { useT } from "@/i18n/useT"
import { cn } from "@/lib/utils"

import type { Crumb } from "../shelf"
import { DROP_ATTRIBUTE } from "../useMapDrag"

/** The trail back out of a folder. Every crumb, root included, takes a dropped map or folder. */
export function Breadcrumb({
  crumbs,
  onOpen,
}: {
  crumbs: readonly Crumb[]
  onOpen: (folderId: string | null) => void
}) {
  const t = useT()
  const parent = crumbs.length >= 2 ? crumbs[crumbs.length - 2].id : null

  return (
    <nav className="flex items-center gap-1 text-[12.5px]">
      <button
        type="button"
        onClick={() => onOpen(parent)}
        title={t("Mindmap", "Back")}
        aria-label={t("Mindmap", "Back")}
        className="grid size-6 place-items-center rounded-md text-ink-2 transition-colors hover:bg-frame-hover hover:text-ink"
      >
        <AppIcon name="common/chevron-left" size={14} />
      </button>

      <CrumbButton label={t("Mindmap", "Title")} folderId={null} onOpen={() => onOpen(null)} />

      {crumbs.map((crumb, index) => (
        <Fragment key={crumb.id ?? index}>
          <span aria-hidden className="text-ink-3">
            /
          </span>
          <CrumbButton
            label={crumb.name}
            current={index === crumbs.length - 1}
            folderId={crumb.id}
            onOpen={() => onOpen(crumb.id)}
          />
        </Fragment>
      ))}
    </nav>
  )
}

function CrumbButton({
  label,
  folderId,
  current,
  onOpen,
}: {
  label: string
  folderId: string | null
  current?: boolean
  onOpen: () => void
}) {
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-current={current ? "page" : undefined}
      {...{ [DROP_ATTRIBUTE]: folderId ?? "" }}
      className={cn(
        "max-w-[220px] truncate rounded-md px-1.5 py-0.5 transition-colors",
        current ? "text-ink" : "text-ink-2 hover:bg-frame-hover hover:text-ink",
      )}
    >
      {label}
    </button>
  )
}
