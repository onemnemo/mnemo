import { cn } from "@/lib/utils"
import type { TitleEdit } from "@/nav/trail-title"

import { TitleField } from "./TitleField"

export function TitleCrumb({ label, edit, className }: { label: string; edit: TitleEdit; className: string }) {
  if (!edit.editing) {
    return (
      <button
        type="button"
        title={edit.label}
        // Keeps the keyboard on whatever the page had focused.
        onMouseDown={(event) => event.preventDefault()}
        onClick={edit.onStart}
        className={cn(className, "cursor-text hover:bg-frame-hover")}
      >
        <span className="truncate">{label}</span>
      </button>
    )
  }
  return <TitleField initial={label} edit={edit} />
}
