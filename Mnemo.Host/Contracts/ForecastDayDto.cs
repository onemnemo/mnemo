using System.Globalization;
using Mnemo.Core.Models.Flashcards;

namespace Mnemo.Host.Contracts;

/// <summary>Day is a UTC day in yyyy-MM-dd so clients can compare it with activity days as plain strings.</summary>
public sealed record ForecastDayDto(string Day, int Due, int New)
{
    public static ForecastDayDto FromModel(FlashcardForecastDay model) =>
        new(model.Day.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture), model.Due, model.New);
}
