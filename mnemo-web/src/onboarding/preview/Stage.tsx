import { useLayoutEffect, useRef, useState, type ReactNode } from "react"

// Lays its content out at a fixed size and scales it to fit the box, keeping the proportions.
export function Stage({
  width,
  height,
  min = 0,
  max = Number.POSITIVE_INFINITY,
  children,
}: {
  width: number
  height: number
  min?: number
  max?: number
  children: ReactNode
}) {
  const box = useRef<HTMLDivElement>(null)
  const [scale, setScale] = useState(1)

  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    const fit = (w: number, h: number) => {
      if (w > 0 && h > 0) setScale(Math.min(max, Math.max(min, Math.min(w / width, h / height))))
    }
    // Measured before the first paint, so the picture never shows at the wrong size.
    const rect = el.getBoundingClientRect()
    fit(rect.width, rect.height)
    if (typeof ResizeObserver === "undefined") return
    const observer = new ResizeObserver(([entry]) => {
      if (entry) fit(entry.contentRect.width, entry.contentRect.height)
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [width, height, min, max])

  return (
    <div ref={box} className="absolute inset-0 overflow-hidden">
      <div
        className="absolute left-1/2 top-1/2"
        style={{ width, height, transform: `translate(-50%, -50%) scale(${scale})` }}
      >
        {children}
      </div>
    </div>
  )
}
