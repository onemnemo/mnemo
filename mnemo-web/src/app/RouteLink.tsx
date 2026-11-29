import type { ComponentPropsWithoutRef, MouseEvent } from "react"

import { navigateTo } from "@/app/router"
import { middleClickOpens } from "@/app/tabs/middle-click"
import { canonicalRoute } from "@/app/tabs/route"
import { cn } from "@/lib/utils"

// A button because the shell is one window with no new tab to open.
export interface RouteLinkProps extends Omit<ComponentPropsWithoutRef<"button">, "type"> {
  // A route hash as the address bar holds it.
  to: string
}

export function RouteLink({ to, className, onClick, ...rest }: RouteLinkProps) {
  const press = (event: MouseEvent<HTMLButtonElement>) => {
    onClick?.(event)
    // A handler that already took the press keeps it.
    if (event.defaultPrevented) return
    navigateTo(to)
  }

  return (
    <button
      {...rest}
      type="button"
      onClick={press}
      {...middleClickOpens(canonicalRoute(to))}
      className={cn("cursor-pointer text-left", className)}
    />
  )
}
