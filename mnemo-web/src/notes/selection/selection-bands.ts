export interface Rect {
  readonly top: number;
  readonly bottom: number;
  readonly left: number;
  readonly right: number;
}

export interface Band {
  readonly top: number;
  readonly left: number;
  readonly width: number;
  readonly height: number;
  readonly roundTop: boolean;
  readonly roundBottom: boolean;
}

const PAD = 2;
const BLEED = 6;

function stacked(a: Rect, b: Rect): boolean {
  return b.top >= a.bottom;
}

export function selectionBands(
  rects: readonly Rect[],
  contiguous: (index: number) => boolean,
): Band[] {
  const bands: Band[] = [];
  for (let i = 0; i < rects.length; i++) {
    const rect = rects[i];
    const previous = i > 0 ? rects[i - 1] : null;
    const next = i + 1 < rects.length ? rects[i + 1] : null;

    const joinedAbove = previous !== null && contiguous(i - 1) && stacked(previous, rect);
    const joinedBelow = next !== null && contiguous(i) && stacked(rect, next);

    const top = joinedAbove ? (previous.bottom + rect.top) / 2 : rect.top - PAD;
    const bottom = joinedBelow ? (rect.bottom + next.top) / 2 : rect.bottom + PAD;

    const band: Band = {
      top,
      height: Math.max(0, bottom - top),
      left: rect.left - BLEED,
      width: Math.max(0, rect.right - rect.left + BLEED * 2),
      roundTop: !joinedAbove,
      roundBottom: !joinedBelow,
    };
    const last = bands[bands.length - 1];
    if (last && !last.roundBottom && !band.roundTop && last.left === band.left && last.width === band.width) {
      bands[bands.length - 1] = {
        ...last,
        height: band.top + band.height - last.top,
        roundBottom: band.roundBottom,
      };
    } else {
      bands.push(band);
    }
  }
  return bands;
}
