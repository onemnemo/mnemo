namespace Mnemo.Core.Models.Flashcards;

/// <summary>Cards are derived from the card type and are not sent.</summary>
/// <param name="Cards">Set only by an import. Imported cards arrive with their history.</param>
public sealed record FlashcardFactDraft(
    string? Id,
    string DeckId,
    string TypeId,
    IReadOnlyDictionary<string, string> Values,
    IReadOnlyDictionary<string, IReadOnlyList<FlashcardAttachment>> Media,
    IReadOnlyList<string> Tags,
    IReadOnlyDictionary<string, FlashcardImportedCard>? Cards = null);

public sealed record FlashcardFactSaved(
    FlashcardFact Fact,
    IReadOnlyList<Flashcard> Cards,
    int Added,
    int Removed);
