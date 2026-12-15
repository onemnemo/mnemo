using System.Globalization;
using System.Text.Json.Nodes;
using Mnemo.Core.Services.Sync;
using Mnemo.Infrastructure.Services.Sync.Merge;
using static Mnemo.Infrastructure.Services.Sync.Adapters.Flashcards.SyncColumn;

namespace Mnemo.Infrastructure.Services.Sync.Adapters.Flashcards;

/// <summary>
/// One study day of a card with its answers, events, undone answers and the settings they were scheduled with.
/// </summary>
internal sealed class FlashcardReviewDayBody
{
    public static readonly IReadOnlyList<SyncColumn> ReviewColumns = new[]
    {
        Text("Uid"), Text("CardId"), Text("DeckId"), Text("SessionId"), Int("Grade"), Text("ReviewedAt"),
        Real("ElapsedDays"), Real("ScheduledDays"), Real("StabilityAfter"), Real("DifficultyAfter"),
        Int("StateBefore"), Int("StateAfter"), Int("Origin"), Text("ParamsId"), Text("TzId"),
        Int("TzOffsetMinutes"), Int("StepIndexAfter"), Text("DueAfter"),
    };

    public static readonly IReadOnlyList<SyncColumn> EventColumns = new[]
    {
        Text("Uid"), Text("CardId"), Text("DeckId"), Text("SessionId"), Int("Kind"), Text("At"),
        Text("ParamsId"), Text("TzId"), Int("TzOffsetMinutes"),
        Int("BeforeState"), Text("BeforeDue"), Real("BeforeStability"), Real("BeforeDifficulty"), Int("BeforeReps"),
        Int("BeforeLapses"), Int("BeforeStep"), Text("BeforeLastReviewedAt"), Text("BeforeBuriedUntil"),
        Int("AfterState"), Text("AfterDue"), Real("AfterStability"), Real("AfterDifficulty"), Int("AfterReps"),
        Int("AfterLapses"), Int("AfterStep"), Text("AfterLastReviewedAt"), Text("AfterBuriedUntil"),
    };

    public SortedDictionary<string, JsonObject> Reviews { get; } = new(StringComparer.Ordinal);

    public SortedDictionary<string, JsonObject> Events { get; } = new(StringComparer.Ordinal);

    public SortedSet<string> Undone { get; } = new(StringComparer.Ordinal);

    /// <summary>Settings rows by id with their exact stored text.</summary>
    public SortedDictionary<string, string> Params { get; } = new(StringComparer.Ordinal);

    /// <summary>The entity id of a study day. The day is the UTC date of the stored time.</summary>
    public static string EntityId(string cardId, string instant) =>
        EntityId(cardId, DateTimeOffset.Parse(instant, CultureInfo.InvariantCulture, DateTimeStyles.RoundtripKind));

    public static string EntityId(string cardId, DateTimeOffset instant) =>
        cardId + "/" + instant.UtcDateTime.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);

    /// <summary>Splits a review day id. Returns false when it is not one.</summary>
    public static bool TrySplitId(string entityId, out string cardId)
    {
        var slash = entityId.LastIndexOf('/');
        cardId = slash > 0 ? entityId[..slash] : "";
        return slash > 0 && DateOnly.TryParseExact(entityId[(slash + 1)..], "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out _);
    }

    public static (string CardId, DateOnly Day) SplitId(string entityId)
    {
        var slash = entityId.LastIndexOf('/');
        if (slash <= 0)
            throw new InvalidOperationException($"'{entityId}' is not a review day id.");
        return (entityId[..slash], DateOnly.ParseExact(entityId[(slash + 1)..], "yyyy-MM-dd", CultureInfo.InvariantCulture));
    }

    public static string Uid(JsonObject row) => row["uid"]!.GetValue<string>();

    public static string? ParamsId(JsonObject row) => row["paramsId"]?.GetValue<string>();

    /// <summary>
    /// The canonical text. It leaves out undone answers and settings that nothing left in the day uses.
    /// </summary>
    public string Serialize()
    {
        var reviews = new JsonArray();
        var used = new HashSet<string>(StringComparer.Ordinal);
        foreach (var (uid, review) in Reviews)
        {
            if (Undone.Contains(uid))
                continue;
            reviews.Add(review.DeepClone());
            if (ParamsId(review) is { } id)
                used.Add(id);
        }
        var events = new JsonArray();
        foreach (var item in Events.Values)
        {
            events.Add(item.DeepClone());
            if (ParamsId(item) is { } id)
                used.Add(id);
        }
        var undone = new JsonArray();
        foreach (var uid in Undone)
            undone.Add(uid);
        var settings = new JsonObject();
        foreach (var (id, json) in Params.Where(p => used.Contains(p.Key)))
            settings[id] = json;
        return JsonMerge.Canonical(new JsonObject { ["reviews"] = reviews, ["events"] = events, ["undone"] = undone, ["params"] = settings });
    }

    public static FlashcardReviewDayBody Parse(string body)
    {
        var node = JsonNode.Parse(body) as JsonObject ?? throw new InvalidOperationException("A synced review day body was not an object.");
        var day = new FlashcardReviewDayBody();
        foreach (var review in (node["reviews"] as JsonArray ?? new JsonArray()).OfType<JsonObject>())
            day.Reviews[Uid(review)] = review;
        foreach (var item in (node["events"] as JsonArray ?? new JsonArray()).OfType<JsonObject>())
            day.Events[Uid(item)] = item;
        foreach (var uid in node["undone"] as JsonArray ?? new JsonArray())
            day.Undone.Add(uid!.GetValue<string>());
        foreach (var (id, json) in node["params"] as JsonObject ?? new JsonObject())
            day.Params[id] = json!.GetValue<string>();
        return day;
    }

    /// <summary>
    /// Combines both days by Uid. The newer stamp wins for a Uid with different content. An undo always wins.
    /// </summary>
    public static string Merge(SyncMergeInput input)
    {
        var local = Parse(input.LocalBody);
        var remote = Parse(input.RemoteBody);
        var localNewer = Hlc.Compare(input.LocalHlc, input.RemoteHlc) > 0;
        var merged = new FlashcardReviewDayBody();
        Union(merged.Reviews, local.Reviews, remote.Reviews, localNewer, JsonNode.DeepEquals);
        Union(merged.Events, local.Events, remote.Events, localNewer, JsonNode.DeepEquals);
        Union(merged.Params, local.Params, remote.Params, localNewer, string.Equals);
        merged.Undone.UnionWith(local.Undone);
        merged.Undone.UnionWith(remote.Undone);
        return merged.Serialize();
    }

    private static void Union<T>(
        SortedDictionary<string, T> into,
        SortedDictionary<string, T> local,
        SortedDictionary<string, T> remote,
        bool localNewer,
        Func<T, T, bool> same)
    {
        foreach (var (key, value) in local)
            into[key] = value;
        foreach (var (key, value) in remote)
        {
            if (!into.TryGetValue(key, out var mine) || (!localNewer && !same(mine, value)))
                into[key] = value;
        }
    }
}
