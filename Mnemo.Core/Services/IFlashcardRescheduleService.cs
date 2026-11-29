using Mnemo.Core.Models.Flashcards;

namespace Mnemo.Core.Services;

/// <summary>Suspended and trashed cards and unknown ids are left alone.</summary>
public interface IFlashcardRescheduleService
{
    /// <summary>Zero is today. matchInterval rewrites stability to hit the desired retention.</summary>
    Task SetDueAsync(IReadOnlyList<string> cardIds, int daysFromNow, bool matchInterval, CancellationToken cancellationToken = default);

    /// <summary>The counts are cleared unless keepCounts is true. The review log always stays.</summary>
    Task ResetAsync(IReadOnlyList<string> cardIds, bool keepCounts, CancellationToken cancellationToken = default);

    /// <summary>Cards with a schedule are left alone. Position is one-based and clamped to the queue.</summary>
    Task RepositionAsync(IReadOnlyList<string> cardIds, FlashcardQueuePlacement placement, int position, CancellationToken cancellationToken = default);

    Task<int> CountNewQueueAsync(string deckId, CancellationToken cancellationToken = default);
}
