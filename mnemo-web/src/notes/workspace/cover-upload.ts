/** A token that names a file must also be collected by Mnemo.Host/Notes/NoteAssetReferenceSource.cs or the file is deleted. */

import { MIN_FRACTION, type ImageCrop } from '@/components/ui/image-editor/geometry';

import { noteAssetRequestPath, uploadNoteAsset } from '../assets/api';

const CUSTOM_COVER_PREFIX = 'asset:';

export function customCoverReference(assetId: string): string {
  return `${CUSTOM_COVER_PREFIX}${assetId}`;
}

export function isCustomCover(token: string | null | undefined): token is string {
  return typeof token === 'string' && token.startsWith(CUSTOM_COVER_PREFIX);
}

/** The prefix is stripped first because the asset resolver rejects a colon. */
export function customCoverRequestPath(token: string | null | undefined): string | null {
  if (!isCustomCover(token)) return null;

  const assetId = token.slice(CUSTOM_COVER_PREFIX.length);
  if (assetId.length === 0 || assetId.includes('/') || assetId.includes('\\') || assetId.includes('..'))
    return null;

  return noteAssetRequestPath(assetId);
}

export async function uploadCover(file: File): Promise<string> {
  const dto = await uploadNoteAsset(file);
  return customCoverReference(dto.assetId);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

/** The window floor must match MIN_FRACTION in the geometry module. */
export function parseCoverCrop(raw: string | null): ImageCrop | null {
  if (!raw) return null;

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof parsed !== 'object' || parsed === null) return null;

  const { x, y, w, h, aspect } = parsed as Record<string, unknown>;
  if (!isFiniteNumber(x) || !isFiniteNumber(y) || !isFiniteNumber(w) || !isFiniteNumber(h) || !isFiniteNumber(aspect))
    return null;
  if (aspect < MIN_FRACTION) return null;
  if (x < 0 || x > 1 || y < 0 || y > 1) return null;
  if (w < MIN_FRACTION || w > 1 || h < MIN_FRACTION || h > 1) return null;
  if (x + w > 1 || y + h > 1) return null;

  return { x, y, w, h, aspect };
}

export function serializeCoverCrop(crop: ImageCrop): string {
  return JSON.stringify(crop);
}
