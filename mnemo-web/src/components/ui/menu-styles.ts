import { cn } from "@/lib/utils"

// Kept out of the component files so both stay fast-refreshable.

// Spelled out since Tailwind reads class names from source. peek/z-layers.test.ts pins it to Z_LAYERS.menu.
export const CONTENT_CLASS =
  "z-[95] min-w-[200px] origin-[var(--radix-popper-transform-origin)] max-h-[var(--radix-popper-available-height)] overflow-y-auto rounded-pop bg-surface-float p-1 text-[13.5px] text-ink shadow-pop outline-none " +
  "data-[state=open]:animate-menu-in data-[state=closed]:pointer-events-none data-[state=closed]:animate-[fade-in_var(--duration-instant)_ease-in_reverse_forwards]"

export const ITEM_CLASS =
  "group/item flex min-h-[30px] cursor-pointer items-center gap-2.5 rounded-md px-2 py-[3px] text-[13.5px] outline-none select-none transition-colors duration-[var(--duration-instant)] data-[disabled]:pointer-events-none data-[disabled]:opacity-45"

export function itemClass(danger?: boolean, emphasis?: boolean): string {
  return cn(
    ITEM_CLASS,
    danger
      ? "text-danger-ink data-[highlighted]:bg-danger-wash"
      : "text-ink-2 data-[highlighted]:bg-frame-hover data-[highlighted]:text-ink",
    emphasis && !danger && "font-medium text-ink",
  )
}

export function subTriggerClass(emphasis?: boolean): string {
  return cn(
    ITEM_CLASS,
    "text-ink-2 data-[highlighted]:bg-frame-hover data-[highlighted]:text-ink data-[state=open]:bg-frame-hover data-[state=open]:text-ink",
    emphasis && "font-medium text-ink",
  )
}

/** The square for a check mark. An empty one is kept to line up the labels. */
export const CHECK_SLOT_CLASS = "grid size-[14px] shrink-0 place-items-center"
export const ICON_CLASS = "text-ink-3 transition-colors duration-[var(--duration-instant)] group-data-[highlighted]/item:text-ink-2"
export const HINT_CLASS = "text-[12px] text-ink-3 tabular-nums"
export const SEPARATOR_CLASS = "mx-1 my-1 h-px bg-line-soft"
export const LABEL_CLASS = "px-2 pb-1 pt-2.5 text-[11.5px] font-medium tracking-[0.01em] text-ink-3 first:pt-1.5"
