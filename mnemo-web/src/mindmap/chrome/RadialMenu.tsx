import { useEffect, useMemo, useRef, useState } from "react"

import { eventKeyToken } from "@/keybinds/chord"

import { RadialHint, RadialHub, SHOW_RING_HINT } from "./RadialHub"
import { RadialPetals } from "./RadialPetals"
import { RadialScrim } from "./RadialScrim"
import type { PaneBox } from "./scrim-path"
import { HANDOVER_DWELL, RING_START, stepRing, type RingSlot, type RingState } from "./radial"
import { pickOf, type RingSector } from "./sectors"

const NOTHING_INERT: ReadonlySet<string> = new Set()
const NO_CUTOUTS: readonly PaneBox[] = []
const NOTHING_REMEMBERED = () => null

export interface RadialMenuProps {
  sectors: readonly RingSector[]
  inert?: ReadonlySet<string>
  at: { x: number; y: number }
  holdKey: string
  subject: string
  cutouts?: readonly PaneBox[]
  remembered?: (sectorId: string) => string | null
  onPick: (id: string, sectorId: string) => void
  onClose: () => void
}

export function RadialMenu({
  sectors,
  inert = NOTHING_INERT,
  at,
  holdKey,
  subject,
  cutouts = NO_CUTOUTS,
  remembered = NOTHING_REMEMBERED,
  onPick,
  onClose,
}: RadialMenuProps) {
  const root = useRef<HTMLDivElement>(null)
  const [ring, setRing] = useState<RingState>(RING_START)
  const hit = ring.hit

  const slots = useMemo(
    (): RingSlot[] => sectors.map((sector) => ({ subs: sector.sub?.length ?? 0, inert: inert.has(sector.id) })),
    [inert, sectors],
  )

  const ringRef = useRef<RingState>(RING_START)
  ringRef.current = ring
  const handlers = useRef({ onPick, onClose, remembered })
  handlers.current = { onPick, onClose, remembered }

  useEffect(() => {
    const node = root.current
    if (node == null) return

    const origin = node.getBoundingClientRect()

    let settle: ReturnType<typeof setTimeout> | undefined
    const track = (dx: number, dy: number, t: number) => {
      const previous = ringRef.current
      const next = stepRing(previous, dx, dy, t, slots)
      ringRef.current = next
      // A pointer that stops sends no events. Its handover dwell is stepped anyway.
      clearTimeout(settle)
      if (next.candidate !== null) {
        settle = setTimeout(() => track(dx, dy, t + HANDOVER_DWELL), HANDOVER_DWELL)
      }
      if (next.hit.hot !== previous.hit.hot || next.hit.sub !== previous.hit.sub) {
        setRing(next)
      }
    }
    const move = (event: PointerEvent) =>
      track(event.clientX - origin.left - at.x, event.clientY - origin.top - at.y, event.timeStamp)

    const commit = (event?: Event) => {
      event?.stopPropagation()
      event?.preventDefault()
      const { hot } = ringRef.current.hit
      const picked = pickOf(sectors, ringRef.current.hit, inert, handlers.current.remembered)
      if (picked !== null && hot !== null) handlers.current.onPick(picked, sectors[hot].id)
      handlers.current.onClose()
    }
    const keyUp = (event: KeyboardEvent) => {
      // Matches the key alone. A modifier released first must not drop the pick.
      if (eventKeyToken(event) === holdKey) commit()
    }
    const keyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") handlers.current.onClose()
    }
    // A key-up in another window never arrives. Leaving the window closes the ring.
    const leave = () => handlers.current.onClose()
    const hidden = () => {
      if (document.hidden) leave()
    }

    window.addEventListener("pointermove", move)
    window.addEventListener("pointerdown", commit, true)
    window.addEventListener("keyup", keyUp)
    window.addEventListener("keydown", keyDown)
    window.addEventListener("blur", leave)
    document.addEventListener("visibilitychange", hidden)
    return () => {
      clearTimeout(settle)
      window.removeEventListener("pointermove", move)
      window.removeEventListener("pointerdown", commit, true)
      window.removeEventListener("keyup", keyUp)
      window.removeEventListener("keydown", keyDown)
      window.removeEventListener("blur", leave)
      document.removeEventListener("visibilitychange", hidden)
    }
  }, [at.x, at.y, holdKey, inert, sectors, slots])

  return (
    <div ref={root} className="pointer-events-none absolute inset-0 z-50 overflow-hidden">
      <RadialScrim cutouts={cutouts} />
      {/* A rect read mid-scale comes back shrunk. Scaling therefore sits on the inner layer. */}
      <div className="absolute inset-0 animate-pop-in" style={{ transformOrigin: `${at.x}px ${at.y}px` }}>
        <div className="absolute" style={{ left: at.x, top: at.y }}>
          <RadialPetals sectors={sectors} inert={inert} hit={hit} />
          <RadialHub sectors={sectors} inert={inert} hit={hit} subject={subject} remembered={remembered} />
        </div>
      </div>
      {SHOW_RING_HINT ? <RadialHint holdKey={holdKey} /> : null}
    </div>
  )
}
