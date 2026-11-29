import type { ImageCrop } from '../../components/ui/image-editor/geometry';

// Names must be lowercase since keys are compared in lowercase.
function at(source: Record<string, unknown>, name: string): unknown {
  if (name in source) return source[name];
  for (const key of Object.keys(source)) {
    if (key.toLowerCase() === name) return source[key];
  }
  return undefined;
}

function fraction(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1 ? value : null;
}

// Smaller values round to zero in the Typst export.
const MIN_FRACTION = 1e-6;

// A malformed shape reads as no crop since all five numbers are only valid together.
export function readCrop(value: unknown): ImageCrop | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const source = value as Record<string, unknown>;

  const x = fraction(at(source, 'x'));
  const y = fraction(at(source, 'y'));
  const w = fraction(at(source, 'w'));
  const h = fraction(at(source, 'h'));
  if (x === null || y === null || w === null || h === null || w < MIN_FRACTION || h < MIN_FRACTION) return null;

  const aspect = at(source, 'aspect');
  if (typeof aspect !== 'number' || !Number.isFinite(aspect) || aspect < MIN_FRACTION) return null;

  return { x, y, w, h, aspect };
}

// A reopened editor can return values that differ in the last bits.
const SAME_CROP_EPSILON = 1e-6;

export function cropsEqual(a: ImageCrop | null, b: ImageCrop | null): boolean {
  if (a === null || b === null) return a === b;
  return (
    Math.abs(a.x - b.x) <= SAME_CROP_EPSILON &&
    Math.abs(a.y - b.y) <= SAME_CROP_EPSILON &&
    Math.abs(a.w - b.w) <= SAME_CROP_EPSILON &&
    Math.abs(a.h - b.h) <= SAME_CROP_EPSILON &&
    Math.abs(a.aspect - b.aspect) <= SAME_CROP_EPSILON
  );
}

// Internal copies round-trip the crop through this JSON.
export function cropAttributeOf(crop: ImageCrop | null): string {
  return crop === null ? '' : JSON.stringify(crop);
}

export function readCropAttribute(value: string | null): ImageCrop | null {
  if (value === null || value.length === 0) return null;
  try {
    return readCrop(JSON.parse(value));
  } catch {
    return null;
  }
}
