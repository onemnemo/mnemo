import type { InputHTMLAttributes, Ref } from "react"

import { cn } from "@/lib/utils"

// Drawn like the outlined dropdown, so a form mixing both reads as one set.
export function TextField({ className, ...props }: InputHTMLAttributes<HTMLInputElement> & { ref?: Ref<HTMLInputElement> }) {
  return (
    <input
      className={cn(
        "h-8 rounded-md bg-transparent px-3 text-[14px] text-ink shadow-[inset_0_0_0_1px_var(--line)] outline-none transition-shadow duration-[var(--duration-fast)]",
        "placeholder:text-ink-3 hover:shadow-[inset_0_0_0_1px_var(--ink-4)] focus:shadow-[inset_0_0_0_1.5px_var(--accent)]",
        "disabled:pointer-events-none disabled:opacity-70",
        className,
      )}
      {...props}
    />
  )
}
