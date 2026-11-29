import { OCCLUSION_MAX_MASKS, type OcclusionDocument } from "../../facts/occlusion"

// Random characters per id.
export const ID_LENGTH = 8

const ALPHABET = "abcdefghijklmnopqrstuvwxyz0123456789"

export type Mint = () => string

// Group labels count too. Either one becomes part of a card key.
export function takenIds(document: OcclusionDocument): Set<string> {
  const taken = new Set<string>()
  for (const mask of document.masks) {
    taken.add(mask.id)
    if (mask.group) taken.add(mask.group)
  }
  return taken
}

function cryptoRandom(): number {
  if (typeof crypto !== "undefined" && typeof crypto.getRandomValues === "function") {
    return crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32
  }
  return Math.random()
}

// Retired ids are never handed out again. That holds after their mask is deleted.
export function createMinter(
  document: OcclusionDocument,
  retired: Iterable<string> = [],
  random: () => number = cryptoRandom,
): Mint {
  const taken = takenIds(document)
  for (const id of retired) taken.add(id)

  return () => {
    for (;;) {
      let id = ""
      for (let i = 0; i < ID_LENGTH; i++) id += ALPHABET[Math.min(ALPHABET.length - 1, Math.floor(random() * ALPHABET.length))]
      if (!taken.has(id)) {
        taken.add(id)
        return id
      }
    }
  }
}

export function roomForMasks(document: OcclusionDocument, count = 1): boolean {
  return document.masks.length + count <= OCCLUSION_MAX_MASKS
}
