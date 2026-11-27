import { describe, expect, it } from "vitest"

import { MODAL_MENU_CLASS } from "@/components/ui/modal-menu"
import { PALETTE_LAYER_CLASS } from "@/components/shell/palette/palette-layer"
import { NESTED_MODAL_CLASS } from "@/components/ui/nested-modal"

import { Z_LAYERS } from "./z-layers"

describe("the app's stacking order", () => {
  it("keeps the toast stack and the dialog queue above the takeover band", () => {
    expect(Z_LAYERS.toast).toBeGreaterThan(Z_LAYERS.onboarding)
    expect(Z_LAYERS.toast).toBeGreaterThan(Z_LAYERS.modal)
    expect(Z_LAYERS.dialog).toBeGreaterThan(Z_LAYERS.onboarding)
    expect(Z_LAYERS.dialog).toBeGreaterThan(Z_LAYERS.modal)
  })

  it("keeps the dialog queue above the toast stack, as before this fix", () => {
    expect(Z_LAYERS.dialog).toBeGreaterThan(Z_LAYERS.toast)
  })

  it("puts a dialog opened from a dialog between the modal and its menus", () => {
    expect(NESTED_MODAL_CLASS).toBe(`z-[${String(Z_LAYERS.nestedModal)}]`)
    expect(Z_LAYERS.nestedModal).toBeGreaterThan(Z_LAYERS.modal)
    expect(Z_LAYERS.nestedModal).toBeLessThan(Z_LAYERS.modalMenu)
  })

  it("puts a menu opened inside a modal above it, and below the palette", () => {
    expect(MODAL_MENU_CLASS).toBe(`z-[${String(Z_LAYERS.modalMenu)}]`)
    expect(Z_LAYERS.modalMenu).toBeGreaterThan(Z_LAYERS.modal)
    expect(Z_LAYERS.modalMenu).toBeLessThan(Z_LAYERS.toast)
  })

  it("puts the palette above the menus inside a modal and below the paste overlay", () => {
    expect(PALETTE_LAYER_CLASS).toBe(`z-[${String(Z_LAYERS.palette)}]`)
    expect(Z_LAYERS.palette).toBeGreaterThan(Z_LAYERS.modalMenu)
    expect(Z_LAYERS.palette).toBeLessThan(Z_LAYERS.progress)
  })
})
