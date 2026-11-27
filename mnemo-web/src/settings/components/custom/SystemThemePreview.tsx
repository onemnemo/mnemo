import { AppIcon } from "@/components/icon/AppIcon"
import { THEMES } from "@/lib/themes"

import { ThemePreview } from "./ThemePreview"

/** Both previews, split on the diagonal, because the answer is whichever one the OS says. */
export function SystemThemePreview() {
  const [light, dark] = THEMES

  return (
    <div className="relative h-[58px] overflow-hidden rounded-md">
      <div className="absolute inset-0">
        <ThemePreview surfaces={light.surfaces} />
      </div>
      <div className="absolute inset-0" style={{ clipPath: "polygon(100% 0, 100% 100%, 0 100%)" }}>
        <ThemePreview surfaces={dark.surfaces} />
      </div>
      {/* Sits on the dark half, so it takes that theme's ink rather than the page's. */}
      <span className="absolute bottom-1.5 right-1.5 grid" style={{ color: dark.surfaces.ink }}>
        <AppIcon name="monitor" size={14} strokeWidth={1.8} />
      </span>
    </div>
  )
}
