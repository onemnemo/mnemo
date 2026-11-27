import type { ThemeSurfaces } from "@/lib/themes"

/**
 * A miniature of the app rather than a strip of swatches. You pick a theme to change how
 * the application looks, so the card shows the application: a rail, a hairline, a page
 * with something written on it.
 */
export function ThemePreview({ surfaces }: { surfaces: ThemeSurfaces }) {
  return (
    <div className="flex h-[58px] overflow-hidden rounded-md" style={{ background: surfaces.canvas }}>
      <div
        className="flex w-[26px] shrink-0 flex-col gap-[5px] p-[6px]"
        style={{ background: surfaces.frame }}
      >
        <span className="h-[4px] w-[13px] rounded-full" style={{ background: surfaces.ink, opacity: 0.75 }} />
        <span className="h-[3px] w-full rounded-full" style={{ background: surfaces.ink, opacity: 0.22 }} />
        <span className="h-[3px] w-[11px] rounded-full" style={{ background: surfaces.ink, opacity: 0.22 }} />
        <span className="h-[3px] w-full rounded-full" style={{ background: surfaces.ink, opacity: 0.22 }} />
      </div>
      <div className="flex flex-1 flex-col gap-[5px] border-l p-[7px]" style={{ borderColor: surfaces.line }}>
        <span className="h-[5px] w-[34px] rounded-full" style={{ background: surfaces.ink, opacity: 0.85 }} />
        <span className="h-[3px] w-full rounded-full" style={{ background: surfaces.ink, opacity: 0.28 }} />
        <span className="h-[3px] w-full rounded-full" style={{ background: surfaces.ink, opacity: 0.28 }} />
        <span className="h-[3px] w-[60%] rounded-full" style={{ background: surfaces.ink, opacity: 0.28 }} />
      </div>
    </div>
  )
}
