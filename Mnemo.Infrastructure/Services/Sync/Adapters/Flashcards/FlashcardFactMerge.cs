using System.Text.Json;
using System.Text.Json.Nodes;
using Mnemo.Core.Models.Flashcards;
using Mnemo.Infrastructure.Services.Flashcards.Persistence;
using Mnemo.Sync;
using Mnemo.Sync.Merge;

namespace Mnemo.Infrastructure.Services.Sync.Adapters.Flashcards;

/// <summary>
/// Merges a fact field by field. All field values are in one column. A plain column merge would let an edit to one
/// field undo a concurrent edit to another. When both devices changed a field the newer text wins. The other text is
/// kept beside it so the editor can show it.
/// </summary>
internal static class FlashcardFactMerge
{
    private const string ConflictsKey = FlashcardFact.SyncConflictsKey;
    private const string ValuesProperty = "valuesJson";
    private const string ExtraProperty = "extra";

    public static string Merge(SyncMergeInput input)
    {
        var b = Object(input.BaseBody);
        var l = Object(input.LocalBody);
        var r = Object(input.RemoteBody);
        var merged = JsonNode.Parse(JsonMerge.MergeObject(input.BaseBody, input.LocalBody, input.LocalHlc, input.RemoteBody, input.RemoteHlc))!.AsObject();
        var localWins = Hlc.Compare(input.LocalHlc, input.RemoteHlc) > 0;

        var baseValues = Values(b);
        var localValues = Values(l);
        var remoteValues = Values(r);
        var olderValues = input.OlderBaseBodies.Select(o => Values(Object(o))).ToList();
        var values = new SortedDictionary<string, string>(StringComparer.Ordinal);
        var lost = new SortedDictionary<string, string>(StringComparer.Ordinal);
        foreach (var field in localValues.Keys.Concat(remoteValues.Keys).Distinct(StringComparer.Ordinal))
        {
            var before = baseValues.GetValueOrDefault(field);
            var local = localValues.GetValueOrDefault(field);
            var remote = remoteValues.GetValueOrDefault(field);
            string? pick;
            if (local == remote || remote == before)
                pick = local;
            else if (local == before)
                pick = remote;
            // A side that still holds an older ancestor's text did not change the field.
            else if (Stale(olderValues, field, local) != Stale(olderValues, field, remote))
                pick = Stale(olderValues, field, local) ? remote : local;
            else if (Stale(olderValues, field, local))
                pick = localWins ? local : remote;
            else
            {
                pick = localWins ? local : remote;
                var other = localWins ? remote : local;
                if (!string.IsNullOrEmpty(other))
                    lost[field] = other;
            }
            if (pick is not null)
                values[field] = pick;
        }
        // A side whose values all came through keeps its own text. A merge that changed no field then writes nothing
        // new. When both sides hold the same values the column merge has already picked the same text on every
        // device.
        if (!Same(values, localValues) || !Same(values, remoteValues))
            merged[ValuesProperty] = Same(values, localValues) ? l[ValuesProperty]?.DeepClone()
            : Same(values, remoteValues) ? r[ValuesProperty]?.DeepClone()
            : FlashcardFactSqlMap.Values(values);

        var extra = MergeExtra(b, l, r, localWins);
        var conflicts = extra[ConflictsKey] as JsonObject ?? new JsonObject();
        foreach (var (field, text) in lost)
            conflicts[field] = text;
        // A mark whose text the field now holds anyway has nothing left to show.
        foreach (var field in conflicts.Select(c => c.Key).ToList())
        {
            if (conflicts[field] is not JsonValue mark || !mark.TryGetValue<string>(out var text) || values.GetValueOrDefault(field) == text)
                conflicts.Remove(field);
        }
        if (conflicts.Count > 0)
            extra[ConflictsKey] = conflicts;
        else
            extra.Remove(ConflictsKey);
        // Extra data that is not an object is left as the row merge picked it.
        if (merged[ExtraProperty] is not (null or JsonObject))
            return JsonMerge.Canonical(merged);
        if (extra.Count > 0)
            merged[ExtraProperty] = extra;
        else
            merged.Remove(ExtraProperty);
        return JsonMerge.Canonical(merged);
    }

    // Extra data and the conflict marks in it merge key by key. A mark is gone when one device dismisses it and the
    // other leaves it alone.
    private static JsonObject MergeExtra(JsonObject b, JsonObject l, JsonObject r, bool localWins)
    {
        var be = Extra(b);
        var le = Extra(l);
        var re = Extra(r);
        var stamps = localWins ? (Local: Hlc.Format(2, 0, "l"), Remote: Hlc.Format(1, 0, "r")) : (Local: Hlc.Format(1, 0, "l"), Remote: Hlc.Format(2, 0, "r"));
        var merged = JsonNode.Parse(JsonMerge.MergeObject(be.ToJsonString(), le.ToJsonString(), stamps.Local, re.ToJsonString(), stamps.Remote))!.AsObject();
        var conflicts = JsonMerge.MergeObject(
            (be[ConflictsKey] as JsonObject ?? new JsonObject()).ToJsonString(),
            (le[ConflictsKey] as JsonObject ?? new JsonObject()).ToJsonString(), stamps.Local,
            (re[ConflictsKey] as JsonObject ?? new JsonObject()).ToJsonString(), stamps.Remote);
        merged[ConflictsKey] = JsonNode.Parse(conflicts);
        return merged;
    }

    private static bool Stale(List<Dictionary<string, string>> older, string field, string? value) =>
        older.Any(o => o.GetValueOrDefault(field) == value);

    private static bool Same(IReadOnlyDictionary<string, string> a, IReadOnlyDictionary<string, string> b) =>
        a.Count == b.Count && a.All(p => b.TryGetValue(p.Key, out var v) && v == p.Value);

    private static Dictionary<string, string> Values(JsonObject row)
    {
        if (row[ValuesProperty] is not JsonValue value || !value.TryGetValue<string>(out var text) || string.IsNullOrEmpty(text))
            return new Dictionary<string, string>(StringComparer.Ordinal);
        try
        {
            return JsonSerializer.Deserialize<Dictionary<string, string>>(text) is { } values
                ? new Dictionary<string, string>(values, StringComparer.Ordinal)
                : new Dictionary<string, string>(StringComparer.Ordinal);
        }
        catch (JsonException)
        {
            return new Dictionary<string, string>(StringComparer.Ordinal);
        }
    }

    private static JsonObject Extra(JsonObject row) =>
        row[ExtraProperty] is JsonObject extra ? (JsonObject)extra.DeepClone() : new JsonObject();

    private static JsonObject Object(string? body) =>
        body is null ? new JsonObject() : JsonNode.Parse(body)!.AsObject();
}
