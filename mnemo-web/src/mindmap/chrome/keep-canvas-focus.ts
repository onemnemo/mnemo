// A press must not take the keyboard from the canvas so the tool keys keep working.
export const keepCanvasFocus = { onMouseDown: (event: React.MouseEvent) => event.preventDefault() }
