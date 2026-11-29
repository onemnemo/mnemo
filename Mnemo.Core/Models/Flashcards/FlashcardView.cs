namespace Mnemo.Core.Models.Flashcards;

public sealed record FlashcardView(
    Flashcard Card,
    FlashcardSchedule Schedule,
    int? IntroPosition = null);
