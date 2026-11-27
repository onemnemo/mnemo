/** The 64px page icon. Presentation only; it is changed from the affordance row. */
export function NoteIcon({ value }: { value: string | null }) {
  if (!value) return null;
  return (
    <span aria-hidden className="inline-block select-none text-[64px] leading-none">
      {value}
    </span>
  );
}
