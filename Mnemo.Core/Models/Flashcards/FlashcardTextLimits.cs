namespace Mnemo.Core.Models.Flashcards;

/// <summary>The endpoint is the only limit. The columns are SQLite TEXT and store any value in full.</summary>
public static class FlashcardTextLimits
{
    public const int MaxNameLength = 200;

    public const int MaxDescriptionLength = 4000;

    public const int MaxTagLength = 64;

    public const int MaxFieldValueLength = 20000;

    public const int MaxCaptionLength = 300;
}
