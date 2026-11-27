// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';

import { bakeImage, bakedImageFileName, copyBakedImage } from './image-bake';

afterEach(() => vi.unstubAllGlobals());

class UnreadableImage {
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;

  set src(_value: string) {
    queueMicrotask(() => this.onerror?.());
  }
}

describe('bakeImage', () => {
  it('carries a translation key when the source cannot be decoded', async () => {
    vi.stubGlobal('Image', UnreadableImage);

    await expect(bakeImage('blob:image', null)).rejects.toMatchObject({
      ns: 'NotesEditor',
      key: 'ImageBakeDecodeFailed',
    });
  });
});

describe('copyBakedImage', () => {
  it('hands the clipboard the pending blob in the same call, before anything resolves', async () => {
    const items: unknown[][] = [];
    const write = vi.fn((list: unknown[]) => {
      items.push(list);
      return Promise.resolve();
    });
    class FakeItem {
      data: Record<string, Promise<Blob>>;
      constructor(data: Record<string, Promise<Blob>>) {
        this.data = data;
      }
    }
    vi.stubGlobal('ClipboardItem', FakeItem);
    vi.stubGlobal('navigator', { clipboard: { write } });

    const pending = new Promise<Blob>(() => {});
    void copyBakedImage(pending);

    expect(write).toHaveBeenCalledTimes(1);
    expect((items[0][0] as FakeItem).data['image/png']).toBe(pending);
  });

  it('rejects when the clipboard cannot take an image', async () => {
    vi.stubGlobal('ClipboardItem', undefined);
    await expect(copyBakedImage(Promise.resolve(new Blob()))).rejects.toThrow();
  });

  it('rejects with a keyed error where the clipboard cannot take an image', async () => {
    vi.stubGlobal('ClipboardItem', undefined);
    vi.stubGlobal('navigator', {});
    await expect(copyBakedImage(Promise.resolve(new Blob()))).rejects.toMatchObject({
      name: 'KeyedError',
      ns: 'NotesEditor',
      key: 'ImageCopyFailed',
    });
  });
});

describe('bakedImageFileName', () => {
  it('names the file after the caption', () => {
    expect(bakedImageFileName('Ventricular action potential', 'Image')).toBe(
      'Ventricular action potential.png',
    );
  });

  it('takes out what a file system would refuse', () => {
    expect(bakedImageFileName('Fig 1: before/after?', 'Image')).toBe('Fig 1_ before_after_.png');
  });

  it('falls back where the caption leaves nothing behind', () => {
    expect(bakedImageFileName('', 'Image')).toBe('Image.png');
    expect(bakedImageFileName('   ', 'Image')).toBe('Image.png');
    expect(bakedImageFileName('...', 'Image')).toBe('Image.png');
  });

  it('keeps the name short enough to save', () => {
    const long = bakedImageFileName('a'.repeat(200), 'Image');
    expect(long.length).toBeLessThanOrEqual(64);
    expect(long.endsWith('.png')).toBe(true);
  });

  it('does not leave a bare dot before the extension when the cap lands on one', () => {
    // The 60-char cap falls exactly on the dot in the middle of this caption, which is not a
    // leading or trailing dot and so is never touched by the ends-only strip on its own.
    const caption = `${'a'.repeat(59)}.${'b'.repeat(10)}`;
    const named = bakedImageFileName(caption, 'Image');
    expect(named).toBe(`${'a'.repeat(59)}.png`);
    expect(named).not.toContain('..png');
  });
});
