export type LabelEditorModule = typeof import("../edit/label-editor")

let loaded: LabelEditorModule | null = null
let loading: Promise<LabelEditorModule> | null = null

export function loadLabelEditor(): Promise<LabelEditorModule> {
  loading ??= import("../edit/label-editor").then((module) => {
    loaded = module
    return module
  })
  return loading
}

export function loadedLabelEditor(): LabelEditorModule | null {
  return loaded
}
