export function scrollContainerOf(element: HTMLElement): HTMLElement | null {
  let node = element.parentElement;
  while (node) {
    const style = getComputedStyle(node);
    if (/(auto|scroll|overlay)/.test(style.overflowY) && node.scrollHeight > node.clientHeight) {
      return node;
    }
    node = node.parentElement;
  }
  return null;
}

interface Box {
  readonly top: number;
  readonly bottom: number;
  readonly left: number;
  readonly right: number;
}

// A null container means the note fills the window so the answer is true.
export function anchorInContainer(anchor: Box, container: HTMLElement | null): boolean {
  if (!container) return true;
  const box = container.getBoundingClientRect();
  return (
    anchor.bottom > box.top &&
    anchor.top < box.bottom &&
    anchor.right > box.left &&
    anchor.left < box.right
  );
}
