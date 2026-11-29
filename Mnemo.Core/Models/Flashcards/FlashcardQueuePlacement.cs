namespace Mnemo.Core.Models.Flashcards;

public enum FlashcardQueuePlacement
{
    Start = 0,

    End = 1,

    /// <summary>One-based position from the front of the queue.</summary>
    At = 2
}
