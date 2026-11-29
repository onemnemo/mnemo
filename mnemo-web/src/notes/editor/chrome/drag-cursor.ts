const CLASS = 'notes-grabbing';
let holders = 0;

export function holdGrabbingCursor(): () => void {
  holders += 1;
  document.documentElement.classList.add(CLASS);
  let released = false;
  return () => {
    if (released) return;
    released = true;
    holders -= 1;
    if (holders === 0) document.documentElement.classList.remove(CLASS);
  };
}
