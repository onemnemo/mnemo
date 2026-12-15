using System;
using Mnemo.Core.Services;

namespace Mnemo.Infrastructure.Services.Flashcards;

public sealed class FlashcardClock
{
    private readonly TimeProvider _time;

    public FlashcardClock(TimeProvider time)
    {
        ArgumentNullException.ThrowIfNull(time);
        _time = time;
    }

    /// <summary>Every stored timestamp is written from this.</summary>
    public DateTimeOffset Now => _time.GetUtcNow();

    public TimeZoneInfo Zone => _time.LocalTimeZone;

    public DateTimeOffset ToLocal(DateTimeOffset instant) =>
        TimeZoneInfo.ConvertTime(instant, _time.LocalTimeZone);

    /// <summary>Days end at startHour so studying after midnight still counts toward the evening.</summary>
    public DateOnly DayOf(DateTimeOffset instant, int startHour) =>
        DateOnly.FromDateTime(ToLocal(instant).DateTime.AddHours(-startHour));

    public DateOnly Today(int startHour) => DayOf(Now, startHour);

    /// <summary>The start is a real instant because the offset moves with daylight saving.</summary>
    public DateTimeOffset StartOf(DateOnly day, int startHour)
    {
        var zone = _time.LocalTimeZone;
        var wall = day.ToDateTime(new TimeOnly(startHour, 0));

        // A spring forward gap removes the start hour. The day then begins an hour later.
        if (zone.IsInvalidTime(wall))
            wall = wall.AddHours(1);

        return new DateTimeOffset(wall, zone.GetUtcOffset(wall));
    }

    /// <summary>Day intervals go to the start of a study day so evening answers come up together.</summary>
    public DateTimeOffset DueAfterDays(DateTimeOffset reviewedAt, int days, int startHour) =>
        StartOf(DayOf(reviewedAt, startHour).AddDays(days), startHour);

    public int DaysBetween(DateTimeOffset from, DateTimeOffset to, int startHour) =>
        DayOf(to, startHour).DayNumber - DayOf(from, startHour).DayNumber;

    public static string KeyOf(DateOnly day) => IStudyDayService.KeyOf(day);

    public string KeyFor(DateTimeOffset instant, int startHour) => KeyOf(DayOf(instant, startHour));

    public string TodayKey(int startHour) => KeyOf(Today(startHour));
}
