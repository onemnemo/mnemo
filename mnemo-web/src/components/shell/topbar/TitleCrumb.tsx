import { cn } from "@/lib/utils"
import type { TitleEdit } from "@/nav/trail-title"

import { TitleField } from "./TitleField"

/** The last crumb when the page lets it be renamed: a button that becomes a field with its text selected. */
export function TitleCrumb({ label, edit, className }: { label: string; edit: TitleEdit; className: string }) {
  if (!edit.editing) {
    return (
      <button
        type="button"
        title={edit.label}
        // A press here must not take the keyboard from whatever the page had it on.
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
