namespace Mnemo.Core.Models.Flashcards;

/// <summary>The file stays in the app images directory. Only its path is stored in the card row.</summary>
public sealed record FlashcardAttachment(
    string Id,
    string Side,
    string FilePath,
    string DisplayName,
    long SizeBytes,
    string? Caption = null)
{
    public const string FrontSide = "front";

    public const string BackSide = "back";
}
