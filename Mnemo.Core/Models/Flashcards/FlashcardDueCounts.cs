namespace Mnemo.Core.Models.Flashcards;

/// <summary>Counts respect the preset's daily caps.</summary>
public sealed record FlashcardDueCounts(int New, int Learning, int Due)
{
    public int Total => New + Learning + Due;

    public static FlashcardDueCounts Empty { get; } = new(0, 0, 0);

    public FlashcardDueCounts Add(FlashcardDueCounts other) =>
        new(New + other.New, Learning + other.Learning, Due + other.Due);
}
