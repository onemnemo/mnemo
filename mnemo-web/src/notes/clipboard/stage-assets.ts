// Only a user cancel abandons the paste because a failed upload keeps the original reference.

import { Fragment } from 'prosemirror-model';
import type { Node as PMNode } from 'prosemirror-model';

import type { EditorServices } from '../editor/registry/types';
import { loadNoteAssetBlob, noteAssetRequestPath } from '../assets/api';

export interface PasteAssetSupport {
  canStage(path: string): boolean;
  loadBytes(path: string, signal: AbortSignal): Promise<Blob>;
  upload(file: File): Promise<string>;
}

export function defaultPasteAssetSupport(services: EditorServices): PasteAssetSupport {
  return {
    canStage: (path) => noteAssetRequestPath(path) !== null,
    loadBytes: (path, signal) => loadNoteAssetBlob(path, signal),
    upload: (file) => services.uploadAsset(file),
  };
}

export function collectStageablePaths(
  content: Fragment,
  support: PasteAssetSupport | undefined,
): string[] {
  if (!support) return [];
  const seen = new Set<string>();
  content.descendants((node) => {
    if (node.type.name !== 'image') return true;
    const path = String(node.attrs.path ?? '');
    if (path !== '' && support.canStage(path)) seen.add(path);
    return true;
  });
  return [...seen];
}

const MIME_EXTENSIONS: Readonly<Record<string, string>> = {
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/gif': '.gif',
  'image/webp': '.webp',
  'image/bmp': '.bmp',
};

// The upload endpoint rejects a mismatched extension. The fetched content type is used instead.
function uploadFileName(path: string, blobType: string): string {
  const fromMime = MIME_EXTENSIONS[blobType];
  if (fromMime) return `image${fromMime}`;
  const dot = path.lastIndexOf('.');
  const ext = dot >= 0 ? path.slice(dot).toLowerCase() : '';
  return `image${/^\.[a-z0-9]+$/.test(ext) ? ext : '.png'}`;
}

function isAbort(err: unknown): boolean {
  return err instanceof DOMException && err.name === 'AbortError';
}

function aborted(): DOMException {
  return new DOMException('Paste cancelled', 'AbortError');
}

// An abort rejects the whole batch.
export async function stageImageAssets(
  paths: readonly string[],
  support: PasteAssetSupport,
  signal: AbortSignal,
  onStaged?: (done: number) => void,
): Promise<Map<string, string>> {
  const staged = new Map<string, string>();
  let done = 0;
  for (const path of paths) {
    if (signal.aborted) throw aborted();
    try {
      const blob = await support.loadBytes(path, signal);
      if (signal.aborted) throw aborted();
      const file = new File([blob], uploadFileName(path, blob.type), { type: blob.type || 'image/png' });
      const newId = await support.upload(file);
      if (signal.aborted) throw aborted();
      if (newId) staged.set(path, newId);
    } catch (err) {
      if (isAbort(err)) throw err;
    }
    onStaged?.(++done);
  }
  return staged;
}

export function remapImagePaths(content: Fragment, staged: Map<string, string>): Fragment {
  return remapAttr(content, 'image', 'path', staged);
}

/** Replaces the values of one attribute on every node of one type, at any depth. */
export function remapAttr(content: Fragment, nodeName: string, attr: string, values: ReadonlyMap<string, string>): Fragment {
  if (values.size === 0) return content;
  const mapped: PMNode[] = [];
  content.forEach((node) => {
    const children = node.content.size > 0 ? remapAttr(node.content, nodeName, attr, values) : node.content;
    const next = node.type.name === nodeName ? values.get(String(node.attrs[attr] ?? '')) : undefined;
    if (next) mapped.push(node.type.create({ ...node.attrs, [attr]: next }, children, node.marks));
    else mapped.push(children === node.content ? node : node.copy(children));
  });
  return Fragment.fromArray(mapped);
}
