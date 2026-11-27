import { Block } from "../kit"
import { ThemeChoices } from "./ThemeChoices"

/**
 * The theme picker.
 *
 * The catalog is client-owned rather than read from GET /themes. The web UI and the desktop app
 * do not share a palette: a theme here is a block of CSS tokens in this bundle, so the only build
 * that can say which themes exist is this one. Asking the server would list themes nothing is
 * styled for.
 */
export function ThemeGalleryRow({
  title,
  description,
}: {
  title: string
  description?: string
}) {
  // A block, not a row: three preview cards do not belong squeezed into the control
  // column beside their own label.
  return (
    <Block label={title} description={description}>
      <ThemeChoices notes />
    </Block>
  )
}
