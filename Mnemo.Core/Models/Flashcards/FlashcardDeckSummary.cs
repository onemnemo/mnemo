namespace Mnemo.Core.Models.Flashcards;

public sealed record FlashcardDeckSummary(
    FlashcardDeckHeader Header,
    int TotalCards,
    int ActiveCards,
    int SuspendedCards,
    FlashcardDueCounts DueCounts,
    int RetentionPercent,
    /// <summary>Zero means no reviews fell in the window. That is not a measured 0%.</summary>
    int RetentionSampleSize = 0)
{
    public string Id => Header.Id;

    public string Name => Header.Name;
}
