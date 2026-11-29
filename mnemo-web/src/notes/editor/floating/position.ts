// Pure because jsdom returns zeros from DOM measurements so the logic stays testable.

export interface Rect {
  readonly top: number;
  readonly bottom: number;
  readonly left: number;
  readonly right: number;
}

export interface Size {
  readonly width: number;
  readonly height: number;
}

export interface Placement {
  readonly top: number;
  readonly left: number;
  readonly showAbove: boolean;
}

// Matches the desktop HeightEstimate for the room a bubble needs above the line.
export const MIN_ABOVE_SPACE = 48;

const GUTTER_ABOVE = 8;
const GUTTER_BELOW = 4;
const EDGE_MARGIN = 4;

// When the bounds cross the value stays at min.
function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), Math.max(min, max));
}

export function placeToolbar(anchor: Rect, size: Size, viewport: Size): Placement {
  const showAbove = anchor.top >= MIN_ABOVE_SPACE;
  const preferredTop = showAbove
    ? anchor.top - size.height - GUTTER_ABOVE
    : anchor.bottom + GUTTER_BELOW;

  const top = clamp(preferredTop, EDGE_MARGIN, viewport.height - size.height - EDGE_MARGIN);

  const center = (anchor.left + anchor.right) / 2;
  const left = clamp(center - size.width / 2, EDGE_MARGIN, viewport.width - size.width - EDGE_MARGIN);

  return { top, left, showAbove };
}

export const MENU_HEIGHT_ESTIMATE = 320;

// Keep in step with the CSS max-height. This value overrides it inline.
export const MENU_MAX_HEIGHT = 340;

const MENU_GUTTER = 4;

export interface MenuPlacement extends Placement {
  /** The caller caps the menu to this so a long list scrolls. */
  readonly maxHeight: number;
}

// Height is decided here since the cap and the top depend on each other.
export function placeMenu(anchor: Rect, size: Size, viewport: Size): MenuPlacement {
  const roomAbove = anchor.top - MENU_GUTTER - EDGE_MARGIN;
  const roomBelow = viewport.height - anchor.bottom - MENU_GUTTER - EDGE_MARGIN;
  const showAbove = roomBelow < MENU_HEIGHT_ESTIMATE && roomAbove > roomBelow;

  // A negative cap reads as no constraint in CSS.
  const maxHeight = Math.max(0, Math.min(MENU_MAX_HEIGHT, showAbove ? roomAbove : roomBelow));
  const height = Math.min(size.height, maxHeight);

  const preferredTop = showAbove ? anchor.top - height - MENU_GUTTER : anchor.bottom + MENU_GUTTER;
  const top = clamp(preferredTop, EDGE_MARGIN, viewport.height - height - EDGE_MARGIN);
  const left = clamp(anchor.left, EDGE_MARGIN, viewport.width - size.width - EDGE_MARGIN);

  return { top, left, showAbove, maxHeight };
}

const CARD_GUTTER = 6;

export function placeCard(anchor: Rect, size: Size, viewport: Size): { top: number; left: number } {
  const left = clamp(anchor.left, EDGE_MARGIN, viewport.width - size.width - EDGE_MARGIN);
  const below = anchor.bottom + CARD_GUTTER;
  const top =
    below + size.height > viewport.height - EDGE_MARGIN
      ? Math.max(EDGE_MARGIN, anchor.top - size.height - CARD_GUTTER)
      : below;
  return { top, left };
}

const POPOVER_GUTTER = 6;

export interface PopoverPlacement {
  /** Measured from the anchor's left so the panel moves with the toolbar. */
  readonly left: number;
  readonly showAbove: boolean;
}

// There is no height cap so the palette flips instead of scrolling.
export function placePopover(anchor: Rect, size: Size, viewport: Size): PopoverPlacement {
  const roomAbove = anchor.top - POPOVER_GUTTER - EDGE_MARGIN;
  const roomBelow = viewport.height - anchor.bottom - POPOVER_GUTTER - EDGE_MARGIN;
  const showAbove = roomBelow < size.height && roomAbove > roomBelow;

  const left = clamp(anchor.left, EDGE_MARGIN, viewport.width - size.width - EDGE_MARGIN);

  return { left: left - anchor.left, showAbove };
}
