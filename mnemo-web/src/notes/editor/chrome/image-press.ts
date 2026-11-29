// Coordinates miss over a picture so the press names the block instead.

export interface ImagePress {
  readonly pos: number;
  readonly sid: string;
}

let pending: ImagePress | null = null;

export function recordImagePress(press: ImagePress): void {
  pending = press;
}

/** The recorded press is cleared by the reading. It can therefore never answer twice. */
export function takeImagePress(): ImagePress | null {
  const press = pending;
  pending = null;
  return press;
}
