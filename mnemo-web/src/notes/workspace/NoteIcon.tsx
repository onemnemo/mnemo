export function NoteIcon({ value }: { value: string | null }) {
  if (!value) return null;
  return (
    <span aria-hidden className="inline-block select-none text-[64px] leading-none">
      {value}
    </span>
  );
}
