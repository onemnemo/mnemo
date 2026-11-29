import { useCallback, useState } from "react"

// Screen readers read nothing unless this announces the swap.

export function useStudyAnnouncer(): { message: string; announce: (message: string) => void } {
  const [message, setMessage] = useState("")

  const announce = useCallback((next: string) => {
    // A repeat gets a trailing space. Screen readers then treat it as new text.
    setMessage((prev) => (prev === next ? `${next} ` : next))
  }, [])

  return { message, announce }
}

export function StudyAnnouncer({ message }: { message: string }) {
  return (
    <div aria-live="polite" role="status" className="sr-only">
      {message}
    </div>
  )
}
