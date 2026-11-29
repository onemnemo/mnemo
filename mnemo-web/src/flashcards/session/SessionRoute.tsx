import { SessionPage } from "./SessionPage"
import { STUDY_ALL } from "./study-all"
import { StudyAllPage } from "./StudyAllPage"

export function SessionRoute({ deckId, mode, scope }: { deckId?: string; mode?: string; scope?: string }) {
  if (deckId === STUDY_ALL) return <StudyAllPage />
  return <SessionPage deckId={deckId} mode={mode} scope={scope} />
}
