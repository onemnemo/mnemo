import { tabs } from "@/app/tabs/store"
import { ContextMenuItem } from "@/components/ui/context-menu"
import { useT } from "@/i18n/useT"

/** Opens a page in a tab beside the current one and switches to it. */
export function OpenInNewTabItem({ route }: { route: string }) {
  const t = useT()
  return (
    <ContextMenuItem icon="plus" onSelect={() => tabs.openBeside(route)}>
      {t("Sidebar", "OpenInNewTab")}
    </ContextMenuItem>
  )
}
