using Mnemo.Core.Models.Flashcards;

namespace Mnemo.Core.Services;

/// <summary>Review commits each grade as it happens. Cram commits nothing.</summary>
public interface IFlashcardSession
{
    FlashcardSessionMode Mode { get; }
    string DeckId { get; }

    bool WritesSchedule { get; }

    bool IsFinished { get; }

    FlashcardView? Current { get; }

    FlashcardSessionProgress Progress { get; }

    string DescribeInterval(FlashcardReviewGrade grade);

    Task GradeAsync(FlashcardReviewGrade grade, CancellationToken cancellationToken = default);

    Task<bool> UndoAsync(CancellationToken cancellationToken = default);

    bool Drop(string cardId) => false;
}
