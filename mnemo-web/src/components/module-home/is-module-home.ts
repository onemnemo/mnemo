export function isModuleHome(key: string, params: readonly string[]): boolean {
  return (key === "notes" || key === "mindmap" || key === "flashcards") && params.length === 0
}
