namespace Mnemo.Core.Models.Flashcards;

/// <summary>A deck's first card as its library tile shows it. A cloze front is already masked.</summary>
public sealed record FlashcardDeckCover(string DeckId, FlashcardType Type, string Front);
