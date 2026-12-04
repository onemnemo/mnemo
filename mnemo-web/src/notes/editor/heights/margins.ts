import type { Margins } from './gaps';

const px = (value: string): number => parseFloat(value) || 0;

// A child's margin joins its parent's when nothing separates them. Paint or layout containment, a scroll container, padding and a border all do.
function passesThrough(style: CSSStyleDeclaration, edge: 'Top' | 'Bottom'): boolean {
  if (style.display !== 'block') return false;
  if (px(style[`padding${edge}`]) !== 0 || px(style[`border${edge}Width`]) !== 0) return false;
  const visibility = style.getPropertyValue('content-visibility');
  if (visibility === 'auto' || visibility === 'hidden') return false;
  if (style.overflowX !== 'visible' || style.overflowY !== 'visible') return false;
  if (/layout|paint|strict|content/.test(style.getPropertyValue('contain'))) return false;
  return true;
}

// Absolutely placed and hidden children take no part in margin collapsing.
function inFlowChild(parent: Element, first: boolean): Element | null {
  const children = parent.children;
  for (let k = 0; k < children.length; k += 1) {
    const child = children[first ? k : children.length - 1 - k];
    const { position, display, float } = getComputedStyle(child);
    if (position !== 'absolute' && position !== 'fixed' && display !== 'none' && float === 'none') return child;
  }
  return null;
}

export function effectiveMargins(element: Element): Margins {
  const sides = { topPositive: 0, topNegative: 0, bottomPositive: 0, bottomNegative: 0 };
  for (const edge of ['Top', 'Bottom'] as const) {
    const positive = edge === 'Top' ? 'topPositive' : 'bottomPositive';
    const negative = edge === 'Top' ? 'topNegative' : 'bottomNegative';
    let current: Element | null = element;
    for (let depth = 0; current && depth < 6; depth += 1) {
      const style = getComputedStyle(current);
      const margin = px(style[`margin${edge}`]);
      if (margin > 0) sides[positive] = Math.max(sides[positive], margin);
      else sides[negative] = Math.min(sides[negative], margin);
      if (!passesThrough(style, edge)) break;
      current = inFlowChild(current, edge === 'Top');
    }
  }
  return sides;
}

// Padding and border are part of the border box but not of the size contain-intrinsic-size sets.
export function verticalChrome(element: Element): number {
  const style = getComputedStyle(element);
  return px(style.paddingTop) + px(style.paddingBottom) + px(style.borderTopWidth) + px(style.borderBottomWidth);
}
