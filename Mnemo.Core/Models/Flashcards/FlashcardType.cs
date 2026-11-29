namespace Mnemo.Core.Models.Flashcards;

public enum FlashcardType
{
    Classic = 0,
    Cloze = 1,

    /// <summary>Stored as an int. The values must not change.</summary>
    Occlusion = 2
}
