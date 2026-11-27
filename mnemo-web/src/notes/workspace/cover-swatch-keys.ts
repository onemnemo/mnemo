import type { KeyboardEvent } from 'react';

const SWATCH_STEP: Record<string, number> = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: 3, ArrowUp: -3 };

/** Arrow keys, Home and End move focus between swatches, clamped at the ends. */
export function moveSwatchFocus(e: KeyboardEvent<HTMLElement>) {
  const all = Array.from(e.currentTarget.parentElement?.querySelectorAll<HTMLElement>('[role=radio]') ?? []);
  const at = all.indexOf(e.currentTarget);
  const step = SWATCH_STEP[e.key];
  const to = e.key === 'Home' ? 0 : e.key === 'End' ? all.length - 1 : step === undefined ? undefined : at + step;
  if (to === undefined) return;
  e.preventDefault();
  all[Math.min(all.length - 1, Math.max(0, to))]?.focus();
}
