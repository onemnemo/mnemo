using Mnemo.Core.Models.Flashcards;

namespace Mnemo.Core.Services;

/// <summary>Touches only the log. An import does not count as studying.</summary>
public interface IFlashcardReviewHistoryService
{
    /// <summary>Trashed cards are skipped.</summary>
    Task<IReadOnlyList<FlashcardReviewLog>> ListForCardsAsync(
        IReadOnlyList<string> cardIds, CancellationToken cancellationToken = default);

    Task<int> AddImportedAsync(
        IReadOnlyList<FlashcardReviewLog> reviews, CancellationToken cancellationToken = default);
}
