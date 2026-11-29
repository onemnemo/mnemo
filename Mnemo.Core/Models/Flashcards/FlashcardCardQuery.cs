namespace Mnemo.Core.Models.Flashcards;

public enum FlashcardCardStateFilter
{
    All = 0,
    Due = 1,
    New = 2,
    Learning = 3,
    Suspended = 4,
    Flagged = 5
}

public enum FlashcardCardSort
{
    Due = 0,
    Front = 1,
    Type = 2,
    Reps = 3,
    Lapses = 4,
    Created = 5
}

public sealed record FlashcardCardQuery(
    string? DeckId,
    string? Text = null,
    FlashcardCardStateFilter State = FlashcardCardStateFilter.All,
    string? Tag = null,
    FlashcardCardSort Sort = FlashcardCardSort.Due,
    bool SortDescending = false,
    int Offset = 0,
    int Limit = 50,
    FlashcardType? Type = null,
    /// <summary>Bounds are inclusive. Max 0 finds cards never forgotten.</summary>
    int? MinLapses = null,
    int? MaxLapses = null,
    string? CardTypeId = null);

public sealed record FlashcardCardPage(
    IReadOnlyList<FlashcardView> Items,
    int TotalCount,
    int Offset,
    int Limit);

public enum FlashcardSearchScope
{
    ActiveOnly = 0,
    IncludeSuspended = 1
}
