namespace Mnemo.Core.Models.Flashcards;

/// <summary>The three study modes. Review persists. Cram and Test do not.</summary>
public enum FlashcardSessionMode
{
    Review = 0,
    Cram = 1,
    Test = 2
}

public enum FlashcardSessionScope
{
    Due = 0,
    All = 1
}

/// <summary>AheadDays covers the next study days. Tomorrow comes first.</summary>
public sealed record FlashcardSessionRequest(
    string DeckId,
    FlashcardSessionMode Mode,
    FlashcardSessionScope Scope = FlashcardSessionScope.Due,
    int? AheadDays = null);

public sealed record FlashcardSessionProgress(int New, int Learning, int Due, int Completed, int Total)
{
    public static FlashcardSessionProgress Empty { get; } = new(0, 0, 0, 0, 0);
}
