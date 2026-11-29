namespace Mnemo.Core.Models.Flashcards;

/// <param name="RetentionPercent">Null on a day with no reviews. That is not a retention of 0%.</param>
public sealed record FlashcardRetentionTrendPoint(
    DateOnly Day,
    int? RetentionPercent,
    int ReviewsCount);
