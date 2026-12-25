import { IconButton } from "@/components/ui/icon-button"
import { Menu, MenuContent, MenuItem, MenuTrigger } from "@/components/ui/menu"
import { useT } from "@/i18n/useT"

import { LAYOUTS } from "../layout/layouts"
import type { useAddView } from "./use-view-actions"

export function AddViewMenu({ addView, onAdded }: { addView: NonNullable<ReturnType<typeof useAddView>>; onAdded: (viewId: string) => void }) {
  const t = useT()
  return (
    <Menu>
      <MenuTrigger asChild>
        <IconButton icon="plus" iconSize={14} label={t("NotesEditor", "DatabaseAddView")} className="shrink-0" />
      </MenuTrigger>
      <MenuContent align="start">
        {LAYOUTS.map((info) => (
          <MenuItem
            key={info.id}
            icon={info.icon}
            onSelect={() => {
              void addView(info.id).then((id) => {
                if (id !== null) onAdded(id)
              })
            }}
          >
            {t("NotesEditor", info.layoutKey)}
          </MenuItem>
        ))}
      </MenuContent>
    </Menu>
  )
}
