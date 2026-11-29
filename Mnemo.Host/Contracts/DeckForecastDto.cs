using Mnemo.Core.Models.Flashcards;

namespace Mnemo.Host.Contracts;

/// <summary>Mirrored by hand in mnemo-web/src/api/types.ts and must change with it.</summary>
public sealed record DeckForecastDto(string DeckId, IReadOnlyList<ForecastDayDto> Days)
{
    public static DeckForecastDto FromModel(string deckId, IReadOnlyList<FlashcardForecastDay> days) =>
        new(deckId, days.Select(ForecastDayDto.FromModel).ToList());
}
