namespace Mnemo.Core.Models.Flashcards;

/// <remarks>A save also removes cards the material still owns but no longer generates.</remarks>
public sealed record FlashcardCardTypePreflight(int RemovedCardCount, int AffectedFactCount);
