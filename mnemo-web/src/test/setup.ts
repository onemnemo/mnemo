import { vi } from "vitest"

class NoopResizeObserver implements ResizeObserver {
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
}

globalThis.ResizeObserver ??= NoopResizeObserver as unknown as typeof ResizeObserver

// Without this flag React warns under the first failing test.
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

// Some files run without a DOM so the globals are checked first.
if (typeof HTMLElement !== "undefined") {
  // jsdom never computes isContentEditable from the attribute, so it is defined here.
  Object.defineProperty(HTMLElement.prototype, "isContentEditable", {
    configurable: true,
    get(this: HTMLElement): boolean {
      const own = this.getAttribute("contenteditable")
      if (own === "true" || own === "") return true
      if (own === "false") return false
      const parent = this.parentElement
      return parent ? parent.isContentEditable : false
    },
  })
}

// ProseMirror calls these box methods to measure a character.
if (typeof Range !== "undefined") {
  Range.prototype.getClientRects ??= function (): DOMRectList {
    const list = [] as unknown as DOMRectList
    return list
  }
  Range.prototype.getBoundingClientRect ??= function (): DOMRect {
    return new DOMRect(0, 0, 0, 0)
  }
}

type ResizeNotifier = (width: number) => void

export interface ResizeObserverController {
  trigger(width: number): void
  readonly observedCount: number
}

// Overrides the no-op above for the current test file only.
export function installControllableResizeObserver(): ResizeObserverController {
  let notifiers: ResizeNotifier[] = []

  class ControllableResizeObserver implements ResizeObserver {
    private readonly callback: ResizeObserverCallback
    constructor(callback: ResizeObserverCallback) {
      this.callback = callback
    }
    observe(): void {
      notifiers.push((width) => {
        this.callback([{ contentRect: { width } } as ResizeObserverEntry], this)
      })
    }
    unobserve(): void {}
    disconnect(): void {
      notifiers = []
    }
  }

  vi.stubGlobal("ResizeObserver", ControllableResizeObserver)

  return {
    trigger(width: number): void {
      for (const notify of notifiers) notify(width)
    },
    get observedCount(): number {
      return notifiers.length
    },
  }
}
