import { Block } from "../kit"
import { ThemeChoices } from "./ThemeChoices"

/** The catalog is client-owned since the web and desktop palettes differ. */
export function ThemeGalleryRow({
  title,
  description,
}: {
  title: string
  description?: string
}) {
  return (
    <Block label={title} description={description}>
      <ThemeChoices />
    </Block>
  )
}
