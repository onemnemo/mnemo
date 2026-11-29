import { NotesWorkspace } from "../workspace/NotesWorkspace"

// The editor, fonts and KaTeX ship as one lazy chunk.
export default function NotesRoute({ noteId }: { noteId?: string }) {
  return <NotesWorkspace noteId={noteId} />
}
