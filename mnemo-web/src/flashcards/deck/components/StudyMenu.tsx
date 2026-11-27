import { Fragment } from "react"

import { MenuItem, MenuSeparator } from "@/components/ui/menu"
import { formatCount } from "@/i18n/plural"
import { useT } from "@/i18n/useT"

import type { StudyItem, StudyRoute } from "../study-menu"

export type StudyGo = (...route: StudyRoute) => void

/** One flat list: what is scheduled, then the practice modes, each with the cards it would draw. */
export function StudyMenu({ items, go }: { items: readonly StudyItem[]; go: StudyGo }) {
  const t = useT()

  return (
    <>
      {items.map((item) => (
        <Fragment key={item.id}>
          {item.separatorBefore ? <MenuSeparator /> : null}
          <MenuItem
            icon={item.icon}
            tooltip={item.tooltipKey ? t("Flashcards", item.tooltipKey) : undefined}
            hint={item.count === null ? undefined : formatCount(item.count)}
            disabled={item.disabled}
            keyShortcuts={item.shortcut?.toUpperCase()}
            onSelect={() => go(...item.route)}
          >
            {t("Flashcards", item.labelKey)}
          </MenuItem>
        </Fragment>
      ))}
    </>
  )
}
