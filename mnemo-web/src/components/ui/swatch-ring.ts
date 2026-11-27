/**
 * The ring around a colour swatch, with a gap in the colour of the surface the swatch sits on.
 * A selected swatch shows the ring, the others show it on hover.
 */
export function swatchRing(selected: boolean, onFloat: boolean): string {
  const gap = onFloat ? "[--ring-gap:var(--surface-float)]" : "[--ring-gap:var(--canvas)]"
  return selected
    ? `${gap} shadow-[0_0_0_2.5px_var(--ring-gap),0_0_0_4px_var(--ink)]`
    : `${gap} hover:shadow-[0_0_0_2.5px_var(--ring-gap),0_0_0_4px_var(--ink-4)]`
}
