/** The two answers to a text that two devices changed at once. */
export function ConflictChoices({
  useOther,
  keep,
  onChoose,
}: {
  useOther: string
  keep: string
  onChoose: (choice: "other" | "keep") => void
}) {
  return (
    <span className="flex flex-wrap gap-1.5">
      {(["other", "keep"] as const).map((choice) => (
        <button
          key={choice}
          type="button"
          onClick={() => onChoose(choice)}
          className="cursor-pointer rounded-md border border-line bg-transparent px-2 py-px text-ink-2 hover:bg-[var(--callout-warn)]"
        >
          {choice === "other" ? useOther : keep}
        </button>
      ))}
    </span>
  )
}
