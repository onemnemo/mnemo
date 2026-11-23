import { SessionPage } from "./SessionPage"
import { STUDY_ALL } from "./study-all"
import { StudyAllPage } from "./StudyAllPage"

/** The study route: one deck, or every deck with work today when the deck id is the study all marker. */
export function SessionRoute({ deckId, mode, scope }: { deckId?: string; mode?: string; scope?: string }) {
  if (deckId === STUDY_ALL) return <StudyAllPage />
  return <SessionPage deckId={deckId} mode={mode} scope={scope} />
}
