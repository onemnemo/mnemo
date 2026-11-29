using System.Globalization;

namespace Mnemo.Core.Services;

/// <summary>A day ends at a configured hour rather than at midnight.</summary>
public interface IStudyDayService
{
    const string DayStartSettingKey = "Flashcards.DayStartHour";

    /// <summary>The app setting wins. Then the Standard preset. Then the built-in default.</summary>
    ValueTask<int> GetDayStartHourAsync(CancellationToken cancellationToken = default);

    ValueTask<DateOnly> DayOfAsync(DateTimeOffset instant, CancellationToken cancellationToken = default);

    ValueTask<DateOnly> TodayAsync(CancellationToken cancellationToken = default);

    ValueTask<string> KeyForAsync(DateTimeOffset instant, CancellationToken cancellationToken = default);

    ValueTask<string> TodayKeyAsync(CancellationToken cancellationToken = default);

    /// <summary>Fixed width and zero padded so keys sort chronologically.</summary>
    static string KeyOf(DateOnly day) => day.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
}
