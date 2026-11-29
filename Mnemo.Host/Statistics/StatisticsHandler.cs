using System.Globalization;
using Mnemo.Core.Models.Statistics;
using Mnemo.Core.Services;
using Mnemo.Host.Contracts;

namespace Mnemo.Host.Statistics;

public enum StatRecordStatus
{
    Found,
    Absent,
    Invalid,
    Failed
}

public sealed record StatRecordResult(StatRecordStatus Status, StatRecordDto? Record, string? ErrorMessage)
{
    public static StatRecordResult Found(StatRecordDto record) => new(StatRecordStatus.Found, record, null);

    public static StatRecordResult Absent() => new(StatRecordStatus.Absent, null, null);

    public static StatRecordResult Invalid(string reason) => new(StatRecordStatus.Invalid, null, reason);

    public static StatRecordResult Failed(string errorMessage) => new(StatRecordStatus.Failed, null, errorMessage);
}

public enum StatListStatus
{
    Ok,
    Invalid,
    Failed
}

public sealed record StatListResult(StatListStatus Status, IReadOnlyList<StatRecordDto> Records, string? ErrorMessage)
{
    private static readonly IReadOnlyList<StatRecordDto> None = Array.Empty<StatRecordDto>();

    public static StatListResult Ok(IReadOnlyList<StatRecordDto> records) => new(StatListStatus.Ok, records, null);

    public static StatListResult Invalid(string reason) => new(StatListStatus.Invalid, None, reason);

    public static StatListResult Failed(string errorMessage) => new(StatListStatus.Failed, None, errorMessage);
}

// Kept out of the endpoint so it can be tested.
public static class StatisticsHandler
{
    // The window read compares keys so the meaning of a day is set where keys are written.
    private const string DayKeyFormat = "yyyy-MM-dd";

    // Allows a year-scale chart without a URL asking for a decade of rows.
    private const int MaxWindowDays = 400;

    // Storage orders by UpdatedAt so a kind over this ceiling loses its oldest entries.
    private const int MaxFetch = 1000;

    public static async Task<StatRecordResult> GetRecordAsync(
        IStatisticsManager statistics,
        string? ns,
        string? kind,
        string? key,
        CancellationToken cancellationToken)
    {
        if (string.IsNullOrWhiteSpace(ns))
            return StatRecordResult.Invalid("A namespace is required.");
        if (string.IsNullOrWhiteSpace(kind))
            return StatRecordResult.Invalid("A kind is required.");
        if (string.IsNullOrWhiteSpace(key))
            return StatRecordResult.Invalid("A key is required.");

        var read = await statistics.GetAsync(ns, kind, key, cancellationToken).ConfigureAwait(false);
        if (!read.IsSuccess)
            return StatRecordResult.Failed(read.ErrorMessage ?? "The statistics record could not be read.");

        // A missing stat is the normal first-run case so it is not an error.
        return read.Value is { } record
            ? StatRecordResult.Found(StatRecordDto.FromModel(record))
            : StatRecordResult.Absent();
    }

    public static async Task<StatListResult> QueryRecordsAsync(
        IStatisticsManager statistics,
        string? ns,
        string? kind,
        string? keyPrefix,
        int? limit,
        bool? descending,
        CancellationToken cancellationToken)
    {
        if (string.IsNullOrWhiteSpace(ns))
            return StatListResult.Invalid("A namespace is required.");

        var query = new StatisticsQuery
        {
            Namespace = ns,
            Kind = string.IsNullOrWhiteSpace(kind) ? null : kind,
            KeyPrefix = string.IsNullOrWhiteSpace(keyPrefix) ? null : keyPrefix,
            // Passed through unclamped since the store clamps it and applies a default.
            Limit = limit ?? 0,
            OrderByUpdatedDescending = descending ?? true
        };

        var read = await statistics.QueryAsync(query, cancellationToken).ConfigureAwait(false);
        return read.IsSuccess
            ? StatListResult.Ok((read.Value ?? []).Select(StatRecordDto.FromModel).ToList())
            : StatListResult.Failed(read.ErrorMessage ?? "The statistics records could not be read.");
    }

    // The query layer cannot filter or sort by key so that happens here.
    // Ordering by UpdatedAt would break when a record is corrected later.
    public static async Task<StatListResult> QueryDailyAsync(
        IStatisticsManager statistics,
        string? ns,
        string? kind,
        string? from,
        string? to,
        CancellationToken cancellationToken)
    {
        if (string.IsNullOrWhiteSpace(ns))
            return StatListResult.Invalid("A namespace is required.");
        if (string.IsNullOrWhiteSpace(kind))
            return StatListResult.Invalid("A kind is required.");

        if (!TryParseDay(from, out var first))
            return StatListResult.Invalid($"'from' must be a {DayKeyFormat} day.");
        if (!TryParseDay(to, out var last))
            return StatListResult.Invalid($"'to' must be a {DayKeyFormat} day.");
        if (first > last)
            return StatListResult.Invalid("'from' is after 'to'.");

        var span = (last - first).Days + 1;
        if (span > MaxWindowDays)
            return StatListResult.Invalid($"A window of {span} days is wider than the {MaxWindowDays}-day maximum.");

        var query = new StatisticsQuery
        {
            Namespace = ns,
            Kind = kind,
            // Fixed-width day keys share a prefix so storage narrows to the window.
            KeyPrefix = SharedPrefix(DayKey(first), DayKey(last)),
            Limit = MaxFetch
        };

        var read = await statistics.QueryAsync(query, cancellationToken).ConfigureAwait(false);
        if (!read.IsSuccess)
            return StatListResult.Failed(read.ErrorMessage ?? "The daily statistics could not be read.");

        var days = new List<(DateTime Day, StatisticsRecord Record)>();
        foreach (var record in read.Value ?? [])
        {
            // A kind can hold non-day keys so those are skipped.
            if (!TryParseDay(record.Key, out var day) || day < first || day > last) continue;
            days.Add((day, record));
        }

        days.Sort((left, right) => left.Day.CompareTo(right.Day));
        return StatListResult.Ok(days.Select(entry => StatRecordDto.FromModel(entry.Record)).ToList());
    }

    private static bool TryParseDay(string? value, out DateTime day) => DateTime.TryParseExact(
        value,
        DayKeyFormat,
        CultureInfo.InvariantCulture,
        DateTimeStyles.None,
        out day);

    private static string DayKey(DateTime day) => day.ToString(DayKeyFormat, CultureInfo.InvariantCulture);

    private static string SharedPrefix(string left, string right)
    {
        var shared = 0;
        while (shared < left.Length && shared < right.Length && left[shared] == right[shared]) shared++;
        return left[..shared];
    }
}
