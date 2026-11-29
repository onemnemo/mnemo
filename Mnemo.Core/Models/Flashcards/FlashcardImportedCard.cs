namespace Mnemo.Core.Models.Flashcards;

/// <remarks>Only the history is kept. The card type decides the content.</remarks>
public sealed record FlashcardImportedCard(
    FlashcardImportedSchedule? Schedule = null,
    FlashcardCardState State = FlashcardCardState.Active);
