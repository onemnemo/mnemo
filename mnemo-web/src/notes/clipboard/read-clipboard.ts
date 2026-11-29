// A clipboard with no nonce is not ours. The paste falls through to the editor.

import type { Slice } from 'prosemirror-model';

import { readStashedSlice, type ClipboardMode } from './internal-buffer';
import { MNEMO_CLIPBOARD_MIME, MNEMO_MODE_ATTR, MNEMO_NONCE_ATTR, type ClipPayload } from './write-clipboard';

export interface InternalPaste {
  readonly slice: Slice;
  readonly mode: ClipboardMode;
}

export interface ClipMeta {
  readonly nonce: string;
  readonly mode: ClipboardMode;
  readonly payload: ClipPayload | null;
}

const nonceInHtml = new RegExp(`${MNEMO_NONCE_ATTR}="([^"]+)"`);
const modeInHtml = new RegExp(`${MNEMO_MODE_ATTR}="([^"]+)"`);

// Any page can set this MIME type so the length is capped before JSON.parse.
const MAX_PAYLOAD_LENGTH = 4_000_000;

export function readClipMeta(data: DataTransfer): ClipMeta | null {
  const payload = parsePayload(data.getData(MNEMO_CLIPBOARD_MIME));
  if (payload) return { nonce: payload.nonce, mode: payload.mode, payload };

  const html = data.getData('text/html');
  if (!html) return null;
  const nonce = nonceInHtml.exec(html)?.[1];
  if (!nonce) return null;
  const mode: ClipboardMode = modeInHtml.exec(html)?.[1] === 'text' ? 'text' : 'blocks';
  return { nonce, mode, payload: null };
}

export function readInternalSlice(data: DataTransfer): InternalPaste | null {
  const meta = readClipMeta(data);
  if (!meta) return null;

  return readStashedSlice(meta.nonce);
}

function parsePayload(raw: string): ClipPayload | null {
  if (!raw || raw.length > MAX_PAYLOAD_LENGTH) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (
      typeof parsed === 'object' && parsed !== null &&
      (parsed as ClipPayload).v === 1 &&
      typeof (parsed as ClipPayload).nonce === 'string' &&
      (parsed as ClipPayload).slice != null
    ) {
      return parsed as ClipPayload;
    }
  } catch {
  }
  return null;
}
