using System;
using System.Collections.Generic;
using System.IO;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Mnemo.Core.Models.Flashcards;
using Mnemo.Infrastructure.Services.Flashcards.Optimizer;

namespace Mnemo.Infrastructure.Services.Flashcards;

/// <summary>
/// Builds the canonical settings text and its hash. Numbers are written as integers with a fixed scale.
/// </summary>
public static class FlashcardSchedulingParams
{
    private const double Scale = 1_000_000d;
    private const int MaxJsonLength = 2048;
    private const int MaxStepMinutes = 525_600;

    /// <summary>Longest zone id a review may carry.</summary>
    public const int MaxZoneIdLength = 64;

    /// <summary>The largest offset from UTC a review may have, in minutes.</summary>
    public const int MaxOffsetMinutes = 1440;

    /// <summary>The params for a preset as the scheduler would apply it right now.</summary>
    public static FlashcardSchedulingSettings For(FlashcardPreset preset)
    {
        ArgumentNullException.ThrowIfNull(preset);

        using var stream = new MemoryStream();
        using (var writer = new Utf8JsonWriter(stream))
        {
            writer.WriteStartObject();
            writer.WriteNumber("version", 1);
            writer.WriteNumber("scheduler", FsrsScheduler.SchedulerVersion);
            writer.WriteString("algorithm", "fsrs-6");
            writer.WriteNumber("retention", Fixed(Math.Clamp(preset.DesiredRetention, FsrsScheduler.MinRetention, FsrsScheduler.MaxRetention)));
            writer.WriteStartArray("weights");
            foreach (var weight in FsrsWeightRules.Resolve(preset))
                writer.WriteNumberValue(Fixed(weight));
            writer.WriteEndArray();
            WriteSteps(writer, "learningSteps", preset.LearningSteps);
            WriteSteps(writer, "relearnSteps", preset.RelearnSteps);
            writer.WriteNumber("dayStartHour", preset.DayStartHour);
            writer.WriteEndObject();
        }

        var json = Encoding.UTF8.GetString(stream.ToArray());
        return new FlashcardSchedulingSettings(IdOf(json), json);
    }

    /// <summary>The id a canonical text is stored under. It is the first 32 hex characters of its SHA-256.</summary>
    public static string IdOf(string json)
    {
        ArgumentNullException.ThrowIfNull(json);
        var hash = SHA256.HashData(Encoding.UTF8.GetBytes(json));
        return Convert.ToHexString(hash, 0, 16).ToLowerInvariant();
    }

    /// <summary>
    /// The zone id to store. It is the IANA id when the platform can convert it and the raw id otherwise.
    /// </summary>
    public static string ZoneId(TimeZoneInfo zone)
    {
        ArgumentNullException.ThrowIfNull(zone);
        return TimeZoneInfo.TryConvertWindowsIdToIanaId(zone.Id, out var iana) ? iana : zone.Id;
    }

    /// <summary>The offset of the zone from UTC at the given time, in whole minutes.</summary>
    public static int OffsetMinutes(TimeZoneInfo zone, DateTimeOffset at)
    {
        ArgumentNullException.ThrowIfNull(zone);
        return (int)zone.GetUtcOffset(at).TotalMinutes;
    }

    private static void WriteSteps(Utf8JsonWriter writer, string name, IReadOnlyList<int> steps)
    {
        writer.WriteStartArray(name);
        foreach (var step in FsrsScheduler.Steps(steps))
            writer.WriteNumberValue(step);
        writer.WriteEndArray();
    }

    /// <summary>
    /// Whether a stored row is canonical settings text this build could have written and its id is the hash of it.
    /// </summary>
    public static bool IsValid(string id, string? json)
    {
        if (json is null || json.Length > MaxJsonLength || !string.Equals(IdOf(json), id, StringComparison.Ordinal))
            return false;

        try
        {
            using var doc = JsonDocument.Parse(json);
            var root = doc.RootElement;
            if (root.ValueKind != JsonValueKind.Object
                || root.GetProperty("version").GetInt32() != 1
                || root.GetProperty("algorithm").GetString() != "fsrs-6")
                return false;

            var retention = root.GetProperty("retention").GetInt64();
            if (retention < Fixed(FsrsScheduler.MinRetention) || retention > Fixed(FsrsScheduler.MaxRetention))
                return false;

            var weights = root.GetProperty("weights");
            if (weights.GetArrayLength() != FsrsWeightRules.Fsrs6Count)
                return false;
            var slot = 0;
            foreach (var weight in weights.EnumerateArray())
            {
                var value = weight.GetInt64();
                if (value < Fixed(FsrsWeightRules.LowerBound(slot)) || value > Fixed(FsrsWeightRules.UpperBound(slot)))
                    return false;
                slot++;
            }

            return StepsValid(root.GetProperty("learningSteps"))
                && StepsValid(root.GetProperty("relearnSteps"))
                && root.GetProperty("dayStartHour").GetInt32() is >= 0 and <= 23;
        }
        catch (Exception ex) when (ex is JsonException or InvalidOperationException or KeyNotFoundException or FormatException)
        {
            return false;
        }
    }

    private static bool StepsValid(JsonElement steps)
    {
        if (steps.GetArrayLength() > 16)
            return false;
        foreach (var step in steps.EnumerateArray())
        {
            if (step.GetInt32() is < 1 or > MaxStepMinutes)
                return false;
        }

        return true;
    }

    private static long Fixed(double value)
    {
        var scaled = value * Scale;
        if (!double.IsFinite(scaled) || Math.Abs(scaled) > MaxFixed)
            throw new ArgumentOutOfRangeException(nameof(value), value, "Not a finite setting that fits the canonical form.");
        return (long)Math.Round(scaled, MidpointRounding.AwayFromZero);
    }

    private const double MaxFixed = 9e15;
}
