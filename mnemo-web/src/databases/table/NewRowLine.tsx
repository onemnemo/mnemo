/** The line under the last row of a group that adds a row to it. */

import { AppIcon } from "@/components/icon/AppIcon"
import { Button } from "@/components/ui/button"
import { useT } from "@/i18n/useT"
import { cn } from "@/lib/utils"

export function NewRowLine({ width, bordered = true, rowIndex, onCreate }: { width?: number; bordered?: boolean; rowIndex?: number; onCreate: () => void }) {
  const t = useT()
  return (
    <div role="row" aria-rowindex={rowIndex} data-new-row style={{ width }} className={bordered ? "h-full border-b border-line-grid" : "h-full"}>
      <Button
        variant="ghost"
        size="sm"
        icon={<AppIcon name="plus" size={14} />}
        onClick={onCreate}
        className={cn("h-full w-full justify-start px-2.5 font-normal text-ink-3", bordered ? "rounded-none" : "rounded-md")}
      >
        {t("NotesEditor", "DatabaseNewPage")}
      </Button>
    </div>
  )
}
