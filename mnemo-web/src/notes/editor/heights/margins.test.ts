// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { effectiveMargins, verticalChrome } from './margins';

function box(html: string, style = ''): HTMLElement {
  const holder = document.createElement('div');
  holder.innerHTML = `<div style="${style}">${html}</div>`;
  document.body.appendChild(holder);
  return holder.firstElementChild as HTMLElement;
}

afterEach(() => {
  document.body.replaceChildren();
});

describe('effectiveMargins', () => {
  it('reads the margins of the block itself', () => {
    const element = box('x', 'margin-top: 12px; margin-bottom: 8px');
    expect(effectiveMargins(element)).toEqual({ topPositive: 12, topNegative: 0, bottomPositive: 8, bottomNegative: 0 });
  });

  it('folds in a first and last child margin when nothing separates them', () => {
    const element = box('<p style="margin-top: 20px; margin-bottom: -22px">x</p>', 'margin-top: 4px');
    expect(effectiveMargins(element)).toEqual({ topPositive: 20, topNegative: 0, bottomPositive: 0, bottomNegative: -22 });
  });

  it('stops at padding, a border and containment', () => {
    const padded = box('<p style="margin-top: 20px">x</p>', 'padding-top: 1px');
    expect(effectiveMargins(padded).topPositive).toBe(0);
    const bordered = box('<p style="margin-top: 20px">x</p>', 'border-top: 1px solid');
    expect(effectiveMargins(bordered).topPositive).toBe(0);
    const contained = box('<p style="margin-top: 20px">x</p>', 'contain: paint');
    expect(effectiveMargins(contained).topPositive).toBe(0);
    const skipped = box('<p style="margin-top: 20px">x</p>', 'content-visibility: auto');
    expect(effectiveMargins(skipped).topPositive).toBe(0);
  });

  it('ignores an absolutely placed first child', () => {
    const element = box('<span style="position: absolute; margin-top: 30px"></span><p style="margin-top: 6px">x</p>');
    expect(effectiveMargins(element).topPositive).toBe(6);
  });
});

describe('verticalChrome', () => {
  it('adds padding and border on both sides', () => {
    const element = box('x', 'padding: 3px 0 5px; border-top: 2px solid; border-bottom: 1px solid');
    expect(verticalChrome(element)).toBe(11);
  });
});
