import { Button } from "./button"

// An empty list during a request or after a failure looks like the data is gone.
// EmptyState is for a whole page with nothing in it. This is one line inside a list.
export function ListState({
  message,
  action,
}: {
  message: string
  action?: { label: string; onClick: () => void }
}) {
  return (
    <div className="flex flex-col items-center gap-2 py-10">
      <p className="text-center text-[13px] text-ink-3">{message}</p>
      {action && (
        <Button variant="ghost" size="sm" onClick={action.onClick}>
          {action.label}
        </Button>
      )}
    </div>
  )
}
