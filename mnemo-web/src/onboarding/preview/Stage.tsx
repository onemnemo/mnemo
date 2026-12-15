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
    if (!el || typeof ResizeObserver === "undefined") return
    const observer = new ResizeObserver(([entry]) => {
      if (!entry) return
      const { width: w, height: h } = entry.contentRect
      if (w > 0 && h > 0) setScale(Math.min(max, Math.max(min, Math.min(w / width, h / height))))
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
