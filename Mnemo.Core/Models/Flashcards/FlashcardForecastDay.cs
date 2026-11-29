using System;

namespace Mnemo.Core.Models.Flashcards;

/// <remarks>Today's due count is the cap-aware queue. Later days are raw counts.</remarks>
/// <param name="New">Only today has a value. It is the remaining new allowance.</param>
public sealed record FlashcardForecastDay(DateOnly Day, int Due, int New)
{
    public int Total => Due + New;
}
