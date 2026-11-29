namespace Mnemo.Core.Models.Flashcards;

public sealed record FlashcardFolder(
    string Id,
    string Name,
    string? ParentId,
    int Order);
