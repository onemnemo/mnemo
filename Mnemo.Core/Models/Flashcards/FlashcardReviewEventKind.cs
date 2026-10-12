namespace Mnemo.Core.Models.Flashcards;

/// <summary>What a manual change to a card's schedule was. Persisted as a number, so append only; zero stays unused.</summary>
public enum FlashcardReviewEventKind
{
    /// <summary>The card was sent back to the new queue.</summary>
    Reset = 1,

    /// <summary>The card was given a due date by hand.</summary>
    SetDue = 2,
}
