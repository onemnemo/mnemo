import { useEffect, useRef, useState, type RefObject } from "react"

import { isEditableTarget } from "@/keybinds/chord"

// These keep Space for themselves. That holds even over the stage.
function takesSpace(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest("button, a[href], select, summary, [role=button], [role=checkbox], [role=menuitem], [role=switch], [role=tab]") !== null
}

export function useSpaceHeld(element: RefObject<HTMLElement | null>): boolean {
  const [held, setHeld] = useState(false)
  const over = useRef(false)

  useEffect(() => {
    const target = element.current
    if (!target) return
    const enter = () => {
      over.current = true
    }
    const leave = () => {
      over.current = false
    }
    const down = (event: KeyboardEvent) => {
      if (event.code !== "Space" || isEditableTarget(event.target) || takesSpace(event.target) || !over.current) return
      event.preventDefault()
      setHeld(true)
    }
    const up = (event: KeyboardEvent) => {
      if (event.code === "Space") setHeld(false)
    }
    const blur = () => setHeld(false)

    target.addEventListener("pointerenter", enter)
    target.addEventListener("pointerleave", leave)
    window.addEventListener("keydown", down)
    window.addEventListener("keyup", up)
    window.addEventListener("blur", blur)
    return () => {
      target.removeEventListener("pointerenter", enter)
      target.removeEventListener("pointerleave", leave)
      window.removeEventListener("keydown", down)
      window.removeEventListener("keyup", up)
      window.removeEventListener("blur", blur)
    }
  }, [element])

  return held
}
