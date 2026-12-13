import { RouteLink } from "@/app/RouteLink"
import { AppIcon } from "@/components/icon/AppIcon"
import { useT } from "@/i18n/useT"
import { cn } from "@/lib/utils"
import type { Crumb } from "@/nav/trail"
import { useTitleEdit } from "@/nav/trail-title"

import { TitleCrumb } from "./TitleCrumb"

const ELLIPSIS = "…"

// Always keeps the first crumb and the last two because people navigate by them.
function collapse(crumbs: Crumb[]): Array<Crumb | null> {
  if (crumbs.length <= 4) return crumbs
  return [crumbs[0], null, ...crumbs.slice(-2)]
}

function Separator() {
  return (
    <span aria-hidden className="shrink-0 px-0.5 text-[13px] text-ink-4">
      /
    </span>
  )
}

export function Breadcrumbs({ crumbs }: { crumbs: Crumb[] }) {
  const shown = collapse(crumbs)
  const titleEdit = useTitleEdit()
  const t = useT()

  return (
    <nav aria-label={t("Topbar", "BreadcrumbLabel")} className="flex min-w-0 flex-1 items-center gap-0.5">
      {shown.map((crumb, index) => {
        const last = index === shown.length - 1

        if (crumb === null) {
          return (
            <div key="ellipsis" className="flex shrink-0 items-center gap-0.5">
              <Separator />
              <span className="px-1 py-[3px] text-[13px] text-ink-3">{ELLIPSIS}</span>
            </div>
          )
        }

        const content = (
          <>
            {crumb.icon && <AppIcon name={crumb.icon} size={14} className="shrink-0 text-ink-icon" />}
            <span className={cn("truncate", !last && "min-w-[2.5rem]")}>{crumb.label}</span>
          </>
        )

        const className = cn(
          "flex min-w-0 items-center gap-1.5 overflow-hidden rounded-[5px] px-1 py-[3px] text-[13px] transition-colors",
          last ? "font-medium text-ink" : cn("shrink text-ink-3", (crumb.href || crumb.onSelect) && "hover:bg-frame-hover hover:text-ink"),
        )

        return (
          <div key={`${crumb.label}-${index}`} className="flex min-w-0 shrink items-center gap-0.5">
            {index > 0 && <Separator />}
            {crumb.editable && last && titleEdit ? (
              <TitleCrumb label={crumb.label} edit={titleEdit} className={className} />
            ) : crumb.onSelect && !last ? (
              <button type="button" onClick={crumb.onSelect} title={crumb.label} className={className} {...crumb.data} style={{ transitionDuration: "var(--duration-fast)" }}>
                {content}
              </button>
            ) : crumb.href && !last ? (
              <RouteLink to={crumb.href} title={crumb.label} className={className} {...crumb.data} style={{ transitionDuration: "var(--duration-fast)" }}>
                {content}
              </RouteLink>
            ) : (
              <span title={crumb.label} className={className} {...crumb.data}>
                {content}
              </span>
            )}
          </div>
        )
      })}
    </nav>
  )
}
