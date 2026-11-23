using Mnemo.Core.Models.Flashcards;

namespace Mnemo.Host.Contracts;

/// <summary>One deck's review forecast, today first. Hand-mirrored in <c>mnemo-web/src/api/types.ts</c>.</summary>
public sealed record DeckForecastDto(string DeckId, IReadOnlyList<ForecastDayDto> Days)
{
    public static DeckForecastDto FromModel(string deckId, IReadOnlyList<FlashcardForecastDay> days) =>
        new(deckId, days.Select(ForecastDayDto.FromModel).ToList());
}
