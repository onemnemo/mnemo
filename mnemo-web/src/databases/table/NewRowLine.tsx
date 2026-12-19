/** The line under the last row of a group that adds a row to it. */

import { AppIcon } from "@/components/icon/AppIcon"
import { Button } from "@/components/ui/button"
import { useT } from "@/i18n/useT"

export function NewRowLine({ width, bordered = true, onCreate }: { width?: number; bordered?: boolean; onCreate: () => void }) {
  const t = useT()
  return (
    <div role="row" data-new-row style={{ width }} className={bordered ? "h-full border-b border-line-grid" : "h-full"}>
      <Button
        variant="ghost"
        size="sm"
        icon={<AppIcon name="plus" size={14} />}
        onClick={onCreate}
        className="h-full w-full justify-start rounded-none px-2.5 text-ink-3"
      >
        {t("NotesEditor", "DatabaseNewPage")}
      </Button>
    </div>
  )
}
