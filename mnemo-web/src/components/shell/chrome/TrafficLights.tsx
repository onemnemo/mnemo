import { useState } from "react"

import { windowPlatform } from "@/lib/platform"
import { cn } from "@/lib/utils"

import { useWindowActions } from "./useWindowActions"

/** The macOS lights at the window's left edge. Draws nothing on other platforms. */
export function TrafficLights({ className }: { className?: string }) {
  const platform = windowPlatform()
  const actions = useWindowActions()
  const [hovered, setHovered] = useState(false)
  if (platform !== "mac") return null

  const colours = { close: "#ff5f57", minimize: "#febc2e", maximize: "#28c840" }
  const glyphs = { close: "✕", minimize: "−", maximize: "+" }
  const ordered = [actions[2], actions[0], actions[1]]

  return (
    <div
      onPointerEnter={() => setHovered(true)}
      onPointerLeave={() => setHovered(false)}
      className={cn("no-drag flex shrink-0 items-center gap-2 self-center pl-3 pr-2", className)}
    >
      {ordered.map((action) => (
        <button
          key={action.key}
          type="button"
          aria-label={action.label}
          title={action.label}
          onClick={action.run}
          className="grid size-3 place-items-center rounded-full"
          style={{ backgroundColor: colours[action.key] }}
        >
          <span
            className={`text-[7px] font-bold leading-none text-black/55 transition-opacity ${hovered ? "opacity-100" : "opacity-0"}`}
            style={{ transitionDuration: "var(--duration-fast)" }}
            aria-hidden
          >
            {action.key === "maximize" && action.maximized ? "−" : glyphs[action.key]}
          </span>
        </button>
      ))}
    </div>
  )
}
