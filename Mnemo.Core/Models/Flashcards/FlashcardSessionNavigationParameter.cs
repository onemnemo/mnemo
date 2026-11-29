namespace Mnemo.Core.Models.Flashcards;

/// <summary>Scope applies only to Cram. Review always uses the scheduled queue.</summary>
public sealed record FlashcardSessionNavigationParameter(
    string DeckId,
    FlashcardSessionMode Mode,
    FlashcardSessionScope Scope = FlashcardSessionScope.Due);
