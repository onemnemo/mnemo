import type { ImageCrop } from '@/components/ui/image-editor/geometry';
import { exportFileName } from '@/api/export-file';
import { KeyedError } from '@/i18n/keyed-error';

// Some machines fail canvas allocation past a few thousand pixels.
export const MAX_BAKED_EDGE = 2048;

function load(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => {
      resolve(image);
    };
    image.onerror = () => {
      reject(new KeyedError('NotesEditor', 'ImageBakeDecodeFailed'));
    };
    image.src = url;
  });
}

// `url` must be same origin or the canvas is tainted and toBlob throws.
export async function bakeImage(url: string, crop: ImageCrop | null): Promise<Blob> {
  const image = await load(url);
  const naturalWidth = image.naturalWidth || image.width;
  const naturalHeight = image.naturalHeight || image.height;
  if (naturalWidth <= 0 || naturalHeight <= 0) throw new KeyedError('NotesEditor', 'ImageBakeNoSize');

  const sx = crop ? crop.x * naturalWidth : 0;
  const sy = crop ? crop.y * naturalHeight : 0;
  const sw = crop ? crop.w * naturalWidth : naturalWidth;
  const sh = crop ? crop.h * naturalHeight : naturalHeight;

  const scale = Math.min(1, MAX_BAKED_EDGE / Math.max(sw, sh));
  const width = Math.max(1, Math.round(sw * scale));
  const height = Math.max(1, Math.round(sh * scale));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) throw new KeyedError('NotesEditor', 'ImageBakeNoCanvas');
  try {
    context.drawImage(image, sx, sy, sw, sh, 0, 0, width, height);
  } catch {
    throw new KeyedError('NotesEditor', 'ImageBakePngFailed');
  }

  return await new Promise<Blob>((resolve, reject) => {
    try {
      canvas.toBlob(
        (blob) => {
          if (blob) resolve(blob);
          else reject(new KeyedError('NotesEditor', 'ImageBakePngFailed'));
        },
        'image/png',
      );
    } catch {
      reject(new KeyedError('NotesEditor', 'ImageBakePngFailed'));
    }
  });
}

// Nothing is awaited before the write since WebKit only accepts it during the click.
export function copyBakedImage(pending: Promise<Blob>): Promise<void> {
  if (typeof ClipboardItem === 'undefined' || !navigator.clipboard?.write) {
    return Promise.reject(new KeyedError('NotesEditor', 'ImageCopyFailed'));
  }
  // Stops the pending blob reporting as unhandled when the write rejects.
  pending.catch(() => {});
  return navigator.clipboard.write([new ClipboardItem({ 'image/png': pending })]);
}

// The cap can leave a trailing dot that must be stripped.
export function bakedImageFileName(caption: string, fallback: string): string {
  const collapsed = caption.replace(/\s+/g, ' ').trim();
  const stem = exportFileName(collapsed, fallback, '')
    .slice(0, 60)
    .replace(/\.+$/, '');
  return `${stem || fallback}.png`;
}
