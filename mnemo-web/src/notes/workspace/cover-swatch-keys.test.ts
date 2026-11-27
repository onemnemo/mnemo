// @vitest-environment jsdom

import type { KeyboardEvent } from 'react';
import { describe, expect, it } from 'vitest';

import { moveSwatchFocus } from './cover-swatch-keys';

function swatches(count: number): HTMLElement[] {
  const group = document.createElement('div');
  document.body.replaceChildren(group);
  return Array.from({ length: count }, () => {
    const el = document.createElement('button');
    el.setAttribute('role', 'radio');
    group.appendChild(el);
    return el;
  });
}

function press(from: HTMLElement, key: string): boolean {
  let prevented = false;
  moveSwatchFocus({ key, currentTarget: from, preventDefault: () => (prevented = true) } as unknown as KeyboardEvent<HTMLElement>);
  return prevented;
}

describe('moveSwatchFocus', () => {
  it('steps by one sideways and by a row of three vertically', () => {
    const all = swatches(9);
    press(all[4], 'ArrowRight');
    expect(document.activeElement).toBe(all[5]);
    press(all[4], 'ArrowLeft');
    expect(document.activeElement).toBe(all[3]);
    press(all[4], 'ArrowDown');
    expect(document.activeElement).toBe(all[7]);
    press(all[4], 'ArrowUp');
    expect(document.activeElement).toBe(all[1]);
  });

  it('clamps at the ends and jumps with Home and End', () => {
    const all = swatches(9);
    press(all[0], 'ArrowLeft');
    expect(document.activeElement).toBe(all[0]);
    press(all[8], 'ArrowDown');
    expect(document.activeElement).toBe(all[8]);
    press(all[4], 'End');
    expect(document.activeElement).toBe(all[8]);
    press(all[4], 'Home');
    expect(document.activeElement).toBe(all[0]);
  });

  it('leaves any other key alone', () => {
    const all = swatches(3);
    expect(press(all[0], 'a')).toBe(false);
  });
});
