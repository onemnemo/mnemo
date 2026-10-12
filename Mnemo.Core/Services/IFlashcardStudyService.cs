using Mnemo.Core.Models.Flashcards;

namespace Mnemo.Core.Services;

/// <summary>Cram and Test never call RecordReviewAsync. Off-schedule practice cannot change the FSRS schedule.</summary>
public interface IFlashcardStudyService
{
    Task<FlashcardDueCounts> GetDueCountsAsync(string deckId, CancellationToken cancellationToken = default);

    Task<FlashcardDueCounts> GetAggregateDueCountsAsync(CancellationToken cancellationToken = default);

    /// <summary>Every day gets an entry and zero counts are included.</summary>
    Task<IReadOnlyList<FlashcardForecastDay>> GetReviewForecastAsync(int days, CancellationToken cancellationToken = default);

    Task<IReadOnlyDictionary<string, IReadOnlyList<FlashcardForecastDay>>> GetDeckForecastsAsync(int days, CancellationToken cancellationToken = default);

    /// <summary>Cram is uncapped and persists nothing.</summary>
    Task<IFlashcardSession> StartSessionAsync(FlashcardSessionRequest request, CancellationToken cancellationToken = default);

    /// <summary>A live session grades from this rather than from its start queue.</summary>
    Task<FlashcardSchedule?> GetScheduleAsync(string cardId, CancellationToken cancellationToken = default);

    Task<FlashcardReviewReceipt> RecordReviewAsync(FlashcardReviewEntry entry, CancellationToken cancellationToken = default);

    /// <param name="liftLeech">Undo removes only the leech tag and suspension.</param>
    /// <param name="releaseSiblings">Undo releases exactly these sibling cards.</param>
    Task<bool> UndoReviewAsync(string deckId, FlashcardSchedule restoredSchedule, long reviewId, string localDay, bool wasNewIntroduction, FlashcardLeechMark? liftLeech = null, IReadOnlyList<string>? releaseSiblings = null, bool chargesReviewCap = true, FlashcardSchedule? expectedCurrent = null, CancellationToken cancellationToken = default);
}
