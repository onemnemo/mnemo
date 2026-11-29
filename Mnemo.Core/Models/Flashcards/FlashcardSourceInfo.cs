namespace Mnemo.Core.Models.Flashcards;

public sealed record FlashcardSourceInfo(
    string SourceType,
    string SourceId,
    string? DisplayLabel);
