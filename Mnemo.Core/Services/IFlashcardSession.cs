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

    /// <summary>False when nothing was graded: the queue was empty, or the card was deleted and has left the queue.</summary>
    Task<bool> GradeAsync(FlashcardReviewGrade grade, CancellationToken cancellationToken = default);

    /// <summary>Whether a grade is left that an undo could still take back.</summary>
    bool CanUndo { get; }

    /// <summary>
    /// False when nothing was undone. Either no grade was left or the card has changed since. In the second case the
    /// review stays and the next undo moves to the grade before it.
    /// </summary>
    Task<bool> UndoAsync(CancellationToken cancellationToken = default);

    bool Drop(string cardId) => false;
}
