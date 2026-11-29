namespace Mnemo.Core.Models.Flashcards;

/// <summary>Date is the local day in yyyy-MM-dd format. It is captured at review time and never recomputed.</summary>
public sealed record FlashcardDailyStat(
    string DeckId,
    string Date,
    int NewIntroduced,
    int ReviewsDone);
