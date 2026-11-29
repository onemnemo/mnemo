using System;
using Mnemo.Core.Models.Flashcards;

namespace Mnemo.Infrastructure.Services.Flashcards.Persistence;

/// <remarks>
/// <paramref name="Id"/> breaks ties between answers with the same timestamp. The column is
/// an autoincrement so the lower id is the earlier answer.
/// </remarks>
public readonly record struct FlashcardReviewRow(
    long Id,
    string CardId,
    FlashcardReviewGrade Grade,
    DateTimeOffset ReviewedAt,
    double ElapsedDays,
    FlashcardFsrsState? StateBefore,
    FlashcardFsrsState StateAfter);
