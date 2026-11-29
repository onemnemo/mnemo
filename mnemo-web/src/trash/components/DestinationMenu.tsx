import { AppIcon } from "@/components/icon/AppIcon"
import { Button } from "@/components/ui/button"
import { Menu, MenuContent, MenuItem, MenuTrigger } from "@/components/ui/menu"
import { useDecksQuery } from "@/flashcards/api"
import { useT } from "@/i18n/useT"

// Only cards ask since a deck can be destroyed while one of its cards is in the trash.
export function DestinationMenu({
  label,
  disabled,
  onChoose,
}: {
  label: string
  disabled?: boolean
  onChoose: (deckId: string) => void
}) {
  const t = useT()
  const decks = useDecksQuery()
  const sorted = [...(decks.data ?? [])].sort((a, b) => a.name.localeCompare(b.name))

  return (
    <Menu>
      <MenuTrigger asChild>
        <Button
          variant="outline"
          size="sm"
          disabled={disabled}
          icon={<AppIcon name="common/folder" size={13} strokeWidth={1.7} />}
        >
          {label}
        </Button>
      </MenuTrigger>
      <MenuContent align="end">
        {sorted.length === 0 ? (
          <MenuItem disabled>{t("Trash", "NoDecks")}</MenuItem>
        ) : (
          sorted.map((deck) => (
            <MenuItem key={deck.id} onSelect={() => onChoose(deck.id)}>
              {deck.name}
            </MenuItem>
          ))
        )}
      </MenuContent>
    </Menu>
  )
}
