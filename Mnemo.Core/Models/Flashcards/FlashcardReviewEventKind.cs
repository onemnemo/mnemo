namespace Mnemo.Core.Models.Flashcards;

/// <summary>
/// The kind of a manual change to a schedule. Stored as a number. Only add values at the end. Zero stays unused.
/// </summary>
public enum FlashcardReviewEventKind
{
    /// <summary>The card was sent back to the new queue.</summary>
    Reset = 1,

    /// <summary>The card was given a due date by hand.</summary>
    SetDue = 2,
}
