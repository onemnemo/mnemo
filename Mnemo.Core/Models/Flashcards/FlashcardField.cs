namespace Mnemo.Core.Models.Flashcards;

/// <summary>Layouts refer to it by name in {{Name}} markers.</summary>
/// <param name="Id">Renaming does not change it.</param>
public sealed record FlashcardField(
    string Id,
    string Name,
    string? Hint = null);
