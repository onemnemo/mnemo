namespace Mnemo.Core.Models.Flashcards;

/// <summary>Test writes only here and never changes scheduling or retention.</summary>
public sealed record FlashcardTestAttempt(
    string Id,
    string DeckId,
    DateTimeOffset StartedAt,
    DateTimeOffset CompletedAt,
    int CardsTested,
    int GotItCount,
    int CloseCount,
    int MissedCount,
    double ScorePct);
