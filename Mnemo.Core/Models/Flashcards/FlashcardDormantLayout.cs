namespace Mnemo.Core.Models.Flashcards;

/// <param name="NeedsFieldName">Empty when the type no longer has the field.</param>
public sealed record FlashcardDormantLayout(
    FlashcardLayout Layout,
    string NeedsFieldName);
