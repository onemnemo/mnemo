/** A press must not take the keyboard from the canvas, so the tool keys keep working after it. */
export const keepCanvasFocus = { onMouseDown: (event: React.MouseEvent) => event.preventDefault() }
