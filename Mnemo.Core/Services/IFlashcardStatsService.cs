using Mnemo.Core.Models.Flashcards;

namespace Mnemo.Core.Services;

/// <summary>Memory stats come only from Review. Test stats come only from test attempts.</summary>
public interface IFlashcardStatsService
{
    Task<int> GetTrueRetentionAsync(string deckId, int windowDays = 30, CancellationToken cancellationToken = default);
    Task<IReadOnlyList<FlashcardRetentionTrendPoint>> GetRetentionTrendAsync(string deckId, int days = 14, CancellationToken cancellationToken = default);

    Task RecordTestAttemptAsync(FlashcardTestAttempt attempt, CancellationToken cancellationToken = default);
    Task<FlashcardTestSummary> GetTestSummaryAsync(string deckId, CancellationToken cancellationToken = default);
    Task<IReadOnlyList<FlashcardTestAttempt>> GetTestTrendAsync(string deckId, int lastN = 20, CancellationToken cancellationToken = default);
}
