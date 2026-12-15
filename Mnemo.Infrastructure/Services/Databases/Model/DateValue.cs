using System.Collections.Concurrent;
using System.Globalization;
using System.Text.Json;

namespace Mnemo.Infrastructure.Services.Databases.Model;

/// <summary>
/// A date cell. It is a day or a wall-clock minute, optionally a range and optionally pinned to a zone.
/// <see cref="Start"/> and <see cref="End"/> are kept as written (<c>YYYY-MM-DD</c> or <c>YYYY-MM-DDTHH:mm</c>).
/// </summary>
public sealed record DateValue(string Start, string? End, string? Tz)
{
    /// <summary>Keys inside <c>v</c> this version does not know, written back unchanged.</summary>
    public IReadOnlyDictionary<string, JsonElement>? Extra { get; init; }

    /// <summary>True when the value carries a time of day rather than a whole day.</summary>
    public bool HasTime => Start.Length == DateValueCodec.WallLength;
}

/// <summary>Reads, writes, orders and converts date values. It is pure and uses no store or clock.</summary>
public static class DateValueCodec
{
    internal const int DayLength = 10;
    internal const int WallLength = 16;

    /// <summary>The earliest instant a value can resolve to: 0001-01-01T00:00:00.000Z.</summary>
    public static readonly long MinInstantTicks = DateTime.MinValue.Ticks;

    /// <summary>The latest instant a value can resolve to: 9999-12-31T23:59:59.999Z, the last whole millisecond.</summary>
    public static readonly long MaxInstantTicks = DateTime.MaxValue.Ticks / TimeSpan.TicksPerMillisecond * TimeSpan.TicksPerMillisecond;

    private static readonly ConcurrentDictionary<string, TimeZoneInfo?> Zones = new(StringComparer.Ordinal);

    /// <summary>
    /// Reads a date value from the <c>v</c> of a date cell. False when <paramref name="element"/> breaks a rule. It
    /// must be an object with no missing or mistyped key, no malformed or impossible date, no mixed forms, no end
    /// before the start and no zone on a whole day.
    /// </summary>
    public static bool TryDecode(JsonElement element, out DateValue value)
    {
        value = null!;
        if (element.ValueKind != JsonValueKind.Object)
            return false;

        string? start = null;
        string? end = null;
        string? tz = null;
        Dictionary<string, JsonElement>? extra = null;
        foreach (var property in element.EnumerateObject())
        {
            switch (property.Name)
            {
                case "start":
                    if (!DatabaseJson.TryString(property.Value, out var s))
                        return false;
                    start = s;
                    break;
                case "end":
                    if (!DatabaseJson.TryString(property.Value, out var e))
                        return false;
                    end = e;
                    break;
                case "tz":
                    if (!DatabaseJson.TryString(property.Value, out var z))
                        return false;
                    tz = z;
                    break;
                default:
                    (extra ??= new(StringComparer.Ordinal))[property.Name] = property.Value.Clone();
                    break;
            }
        }

        if (start is null)
            return false;

        var candidate = new DateValue(start, end, tz) { Extra = DatabaseJson.FreezeExtra(extra) };
        if (!IsValid(candidate))
            return false;

        value = candidate;
        return true;
    }

    /// <summary>True when <paramref name="value"/> follows every rule of a date value.</summary>
    public static bool IsValid(DateValue value)
    {
        if (!TryParseWall(value.Start, out _))
            return false;
        if (value.End is not null && (value.End.Length != value.Start.Length || !TryParseWall(value.End, out _) || string.CompareOrdinal(value.End, value.Start) < 0))
            return false;
        return value.Tz is null || (value.Tz.Length > 0 && value.HasTime);
    }

    /// <summary>Writes a date value as <c>start</c>, then <c>end</c> and <c>tz</c> when set, then any keys this version did not read.</summary>
    public static void Write(Utf8JsonWriter writer, DateValue value)
    {
        writer.WriteStartObject();
        writer.WriteString("start", value.Start);
        if (value.End is not null)
            writer.WriteString("end", value.End);
        if (value.Tz is not null)
            writer.WriteString("tz", value.Tz);
        DatabaseJson.WriteExtra(writer, value.Extra);
        writer.WriteEndObject();
    }

    /// <summary>
    /// Splits <c>YYYY-MM-DD</c> or <c>YYYY-MM-DDTHH:mm</c> into a wall time. False for anything else such as seconds,
    /// an offset or <c>Z</c>, year 0000, a day that does not exist or a non-ASCII digit.
    /// </summary>
    public static bool TryParseWall(string text, out DateTime wall)
    {
        wall = default;
        if (text.Length != DayLength && text.Length != WallLength)
            return false;
        if (text[4] != '-' || text[7] != '-' || (text.Length == WallLength && (text[10] != 'T' || text[13] != ':')))
            return false;

        if (!Digits(text, 0, 4, out var year) || !Digits(text, 5, 2, out var month) || !Digits(text, 8, 2, out var day))
            return false;

        var hour = 0;
        var minute = 0;
        if (text.Length == WallLength && (!Digits(text, 11, 2, out hour) || !Digits(text, 14, 2, out minute)))
            return false;

        if (year < 1 || month is < 1 or > 12 || day < 1 || day > DateTime.DaysInMonth(year, month) || hour > 23 || minute > 59)
            return false;

        wall = new DateTime(year, month, day, hour, minute, 0, DateTimeKind.Unspecified);
        return true;
    }

    private static bool Digits(string text, int from, int count, out int value)
    {
        value = 0;
        for (var i = from; i < from + count; i++)
        {
            var c = text[i];
            if (c is < '0' or > '9')
                return false;
            value = value * 10 + (c - '0');
        }

        return true;
    }

    /// <summary>
    /// The instant a value starts at in UTC ticks. A whole day starts at midnight in the viewer's zone. A wall time
    /// is that time in <see cref="DateValue.Tz"/>. The viewer's zone is used when the zone is absent or unknown to
    /// this machine. A time inside a daylight saving gap moves forward by the gap. An ambiguous time takes the
    /// earlier instant. The result is clamped to <see cref="MinInstantTicks"/> and <see cref="MaxInstantTicks"/>.
    /// </summary>
    public static long StartInstantTicks(DateValue value, string viewerZoneId) =>
        InstantTicks(value.Start, value.Tz, viewerZoneId);

    /// <summary>The instant a value ends at, or null when it has no end. Resolved like the start.</summary>
    public static long? EndInstantTicks(DateValue value, string viewerZoneId) =>
        value.End is null ? null : InstantTicks(value.End, value.Tz, viewerZoneId);

    private static long InstantTicks(string text, string? tz, string viewerZoneId)
    {
        if (!TryParseWall(text, out var wall))
            throw new ArgumentException("Not a date value.", nameof(text));

        var zone = (text.Length == WallLength && tz is not null ? FindZone(tz) : null) ?? FindZone(viewerZoneId) ?? TimeZoneInfo.Utc;
        var offset = OffsetFor(zone, wall);
        var ticks = wall.Ticks - offset.Ticks;
        return Math.Clamp(ticks, MinInstantTicks, MaxInstantTicks);
    }

    private static TimeSpan OffsetFor(TimeZoneInfo zone, DateTime wall)
    {
        try
        {
            if (zone.IsInvalidTime(wall))
            {
                var before = wall.Ticks > TimeSpan.TicksPerDay ? wall.AddDays(-1) : wall;
                return zone.GetUtcOffset(before);
            }

            if (zone.IsAmbiguousTime(wall))
                return zone.GetAmbiguousTimeOffsets(wall).Max();

            return zone.GetUtcOffset(wall);
        }
        catch (ArgumentException)
        {
            return zone.BaseUtcOffset;
        }
    }

    private static TimeZoneInfo? FindZone(string id) =>
        Zones.GetOrAdd(id, static key =>
        {
            try
            {
                return TimeZoneInfo.FindSystemTimeZoneById(key);
            }
            catch (Exception ex) when (ex is TimeZoneNotFoundException or InvalidTimeZoneException or ArgumentException)
            {
                return null;
            }
        });

    /// <summary>
    /// Orders two date values for sorting. First by start instant, then a whole day before a wall time at the same
    /// instant and then by end instant with no end first.
    /// </summary>
    public static int Compare(DateValue a, DateValue b, string viewerZoneId)
    {
        var byStart = StartInstantTicks(a, viewerZoneId).CompareTo(StartInstantTicks(b, viewerZoneId));
        if (byStart != 0)
            return byStart;

        var byForm = a.HasTime.CompareTo(b.HasTime);
        if (byForm != 0)
            return byForm;

        return (EndInstantTicks(a, viewerZoneId), EndInstantTicks(b, viewerZoneId)) switch
        {
            (null, null) => 0,
            (null, _) => -1,
            (_, null) => 1,
            var (x, y) => x!.Value.CompareTo(y!.Value),
        };
    }

    /// <summary>An instant as <c>yyyy-MM-ddTHH:mm:ss.fffZ</c>, the form the shared test vectors use.</summary>
    public static string FormatInstant(long ticks) =>
        new DateTime(ticks, DateTimeKind.Utc).ToString("yyyy-MM-dd'T'HH:mm:ss.fff'Z'", CultureInfo.InvariantCulture);
}
