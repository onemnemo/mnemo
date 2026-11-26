// @vitest-environment jsdom

import katex from 'katex';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { clearMathCache, fallbackClass, renderMath } from './katex';

function render(source: string, display = false): HTMLElement {
  const host = document.createElement('span');
  renderMath(host, source, source, { display });
  return host;
}

describe('renderMath cache', () => {
  afterEach(() => {
    clearMathCache();
    vi.restoreAllMocks();
  });

  it('typesets a repeated source once and gives identical output', () => {
    const spy = vi.spyOn(katex, 'renderToString');
    const a = render('x^2');
    const b = render('x^2');
    expect(spy).toHaveBeenCalledTimes(1);
    expect(b.innerHTML).toBe(a.innerHTML);
    expect(a.innerHTML).toContain('katex');
  });

  it('keeps inline and display renders apart', () => {
    const spy = vi.spyOn(katex, 'renderToString');
    const inline = render(String.raw`\sum_i x_i`);
    const display = render(String.raw`\sum_i x_i`, true);
    expect(spy).toHaveBeenCalledTimes(2);
    expect(display.innerHTML).not.toBe(inline.innerHTML);
  });

  it('renders invalid latex in place and keeps rendering it the same', () => {
    const a = render(String.raw`\frac{`);
    const b = render(String.raw`\frac{`);
    expect(b.innerHTML).toBe(a.innerHTML);
    expect(a.classList.contains(fallbackClass)).toBe(false);
  });

  it('falls back to plain source when katex throws and does not cache it', () => {
    const spy = vi.spyOn(katex, 'renderToString').mockImplementation(() => {
      throw new Error('boom');
    });
    const host = render('y');
    expect(host.classList.contains(fallbackClass)).toBe(true);
    expect(host.textContent).toBe('y');
    spy.mockRestore();
    const ok = render('y');
    expect(ok.classList.contains(fallbackClass)).toBe(false);
  });
});
