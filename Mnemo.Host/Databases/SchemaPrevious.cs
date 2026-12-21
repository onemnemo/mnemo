using System.Text.Json;
using System.Text.Json.Nodes;
using Mnemo.Infrastructure.Services.Databases.Model;

namespace Mnemo.Host.Databases;

/// <summary>
/// What a schema edit replaced. Holds the values the changed fields of each property, option and view had before the
/// edit and nothing else. It compares the record before and after the edit field by field. An edit made elsewhere to
/// another field is then never part of it.
/// <para>
/// The shape is <c>{ title?, properties?: [{ id, fields }], options?: [{ propertyId, optionId, fields }], views?: [{
/// id, fields }], removedViews?: [{ index, view }], addedViews?: [id] }</c>. A field is a top-level key of the stored
/// element. A property's settings are reported as fields of the property. These are <c>format</c>, <c>decimals</c>,
/// <c>hour12</c>, <c>default</c> and every other key of <c>config</c> except <c>options</c>. The place of an option
/// is reported as <c>afterOptionId</c>, which is the option before it. A field that was absent is null. A filter or
/// sort edit reports the whole <c>filters</c> or <c>sorts</c> field.
/// </para>
/// <para>
/// A type change that rewrote cells adds <c>cells: [{ propertyId, before, after }]</c>. Each is a map from note id to
/// the stored cell. It is needed because the new cells do not say exactly what the old ones held.
/// </para>
/// </summary>
internal static class SchemaPrevious
{
    /// <summary>
    /// The placement field of an option. Holds the id of the option before it, or null for the first.
    /// </summary>
    internal const string AfterOptionId = "afterOptionId";

    /// <summary>
    /// The config key that holds the options. They are reported as option entries and not as property fields.
    /// </summary>
    private const string OptionsKey = "options";

    /// <summary>The cells an edit rewrote, by property.</summary>
    internal sealed class Cells
    {
        private readonly Dictionary<string, (JsonObject Before, JsonObject After)> _byProperty = new(StringComparer.Ordinal);

        public Func<DatabaseRow, IReadOnlyDictionary<string, CellValue>?> Watch(Func<DatabaseRow, IReadOnlyDictionary<string, CellValue>?> change) => row =>
        {
            if (change(row) is not { } next)
                return null;
            foreach (var (propertyId, now) in next)
            {
                if (!row.Values.TryGetValue(propertyId, out var was) || was == now)
                    continue;
                if (!_byProperty.TryGetValue(propertyId, out var changed))
                    _byProperty[propertyId] = changed = ([], []);
                changed.Before[row.NoteId] = JsonNode.Parse(CellValueCodec.Encode(was));
                changed.After[row.NoteId] = JsonNode.Parse(CellValueCodec.Encode(now));
            }

            return next;
        };

        public JsonArray Describe() =>
            [.. _byProperty.Select(pair => new JsonObject { ["propertyId"] = pair.Key, ["before"] = pair.Value.Before, ["after"] = pair.Value.After })];
    }

    /// <summary>Null when nothing a restore could put back changed.</summary>
    public static JsonObject? Describe(DatabaseRecord before, DatabaseRecord after, Cells? cells = null)
    {
        var result = new JsonObject();
        if (before.Title != after.Title)
            result["title"] = before.Title;

        var properties = new JsonArray();
        var options = new JsonArray();
        var addedProperties = new JsonArray();
        var addedOptions = new JsonArray();
        var beforeProperties = ById(Elements(DatabaseSchemaCodec.EncodeProperties(before.Properties)));
        var afterProperties = ById(Elements(DatabaseSchemaCodec.EncodeProperties(after.Properties)));
        foreach (var (id, was) in beforeProperties)
        {
            if (!afterProperties.TryGetValue(id, out var now))
                continue;

            if (Diff(Flatten(was), Flatten(now)) is { } fields)
                properties.Add(new JsonObject { ["id"] = id, ["fields"] = fields });
            DescribeOptions(id, was, now, options, addedOptions);
        }

        foreach (var (id, now) in afterProperties)
        {
            if (beforeProperties.ContainsKey(id))
                continue;
            addedProperties.Add(id);
            foreach (var option in OptionList(now))
            {
                if (IdOf(option) is { } optionId)
                    addedOptions.Add(new JsonObject { ["propertyId"] = id, ["optionId"] = optionId });
            }
        }

        var views = new JsonArray();
        var removed = new JsonArray();
        var added = new JsonArray();
        var beforeViews = Elements(DatabaseSchemaCodec.EncodeViews(before.Views));
        var afterViews = ById(Elements(DatabaseSchemaCodec.EncodeViews(after.Views)));
        var beforeIds = new HashSet<string>(StringComparer.Ordinal);
        for (var index = 0; index < beforeViews.Count; index++)
        {
            if (beforeViews[index] is not JsonObject was || IdOf(was) is not { } id)
                continue;

            beforeIds.Add(id);
            if (!afterViews.TryGetValue(id, out var now))
            {
                removed.Add(new JsonObject { ["index"] = index, ["view"] = was.DeepClone() });
                continue;
            }

            if (Diff(Plain(was), Plain(now)) is { } fields)
                views.Add(new JsonObject { ["id"] = id, ["fields"] = fields });
        }

        foreach (var id in afterViews.Keys)
        {
            if (!beforeIds.Contains(id))
                added.Add(id);
        }

        Put(result, "addedProperties", addedProperties);
        Put(result, "addedOptions", addedOptions);
        Put(result, "properties", properties);
        Put(result, "options", options);
        Put(result, "views", views);
        Put(result, "removedViews", removed);
        Put(result, "addedViews", added);
        Put(result, "cells", cells?.Describe() ?? []);
        return result.Count == 0 ? null : result;
    }

    private static void Put(JsonObject target, string key, JsonArray items)
    {
        if (items.Count > 0)
            target[key] = items;
    }

    private static void DescribeOptions(string propertyId, JsonObject was, JsonObject now, JsonArray into, JsonArray added)
    {
        var before = OptionList(was);
        var after = OptionList(now);
        var beforeById = ById(before);
        var afterById = ById(after);
        var common = before.Select(IdOf).Where(id => id is not null && afterById.ContainsKey(id)).Select(id => id!).ToList();
        var commonAfter = after.Select(IdOf).Where(id => id is not null && beforeById.ContainsKey(id)).Select(id => id!).ToList();
        var stays = LongestCommonOrder(common, commonAfter);

        foreach (var node in after)
        {
            if (IdOf(node) is { } addedId && !beforeById.ContainsKey(addedId))
                added.Add(new JsonObject { ["propertyId"] = propertyId, ["optionId"] = addedId });
        }

        string? previousId = null;
        foreach (var node in before)
        {
            if (node is not JsonObject option || IdOf(option) is not { } id || !afterById.TryGetValue(id, out var changed))
                continue;

            var fields = Diff(Plain(option), Plain(changed)) ?? new JsonObject();
            // A place is reported only for an option that moved. The ones it moved past get none.
            if (!stays.Contains(id))
                fields[AfterOptionId] = previousId;
            previousId = id;

            if (fields.Count > 0)
                into.Add(new JsonObject { ["propertyId"] = propertyId, ["optionId"] = id, ["fields"] = fields });
        }
    }

    /// <summary>
    /// The ids of the longest run that keeps its relative order from one list to the other. Both lists hold the same
    /// ids. It never compares every option with every other because a property can have thousands of options.
    /// </summary>
    internal static HashSet<string> LongestCommonOrder(IReadOnlyList<string> first, IReadOnlyList<string> second)
    {
        var places = new Dictionary<string, int>(StringComparer.Ordinal);
        for (var i = 0; i < second.Count; i++)
            places.TryAdd(second[i], i);

        // runs[n] holds the places a run of n + 1 options can start at, smallest first. Its last place falls as n grows.
        var runs = new List<List<int>>();
        for (var i = first.Count - 1; i >= 0; i--)
        {
            var place = places[first[i]];
            int low = 0, high = runs.Count;
            while (low < high)
            {
                var middle = (low + high) / 2;
                if (runs[middle][^1] > place)
                    low = middle + 1;
                else
                    high = middle;
            }

            if (low == runs.Count)
                runs.Add([]);
            runs[low].Add(place);
        }

        var kept = new HashSet<string>(StringComparer.Ordinal);
        var last = -1;
        for (var n = runs.Count - 1; n >= 0; n--)
        {
            last = runs[n].First(place => place > last);
            kept.Add(second[last]);
        }

        return kept;
    }

    // ---- Reading stored elements ---------------------------------------------------------------------

    internal static List<JsonNode?> Elements(string json) => [.. JsonNode.Parse(json)!.AsArray()];

    internal static JsonObject? OptionConfig(JsonObject property) => property["config"] as JsonObject;

    internal static List<JsonNode?> OptionList(JsonObject property) =>
        OptionConfig(property)?[OptionsKey] is JsonArray array ? [.. array] : [];

    internal static string? IdOf(JsonNode? node) =>
        node is JsonObject obj && obj["id"] is JsonValue value && value.TryGetValue<string>(out var id) ? id : null;

    internal static Dictionary<string, JsonObject> ById(IEnumerable<JsonNode?> nodes)
    {
        var map = new Dictionary<string, JsonObject>(StringComparer.Ordinal);
        foreach (var node in nodes)
        {
            if (node is JsonObject obj && IdOf(obj) is { } id)
                map.TryAdd(id, obj);
        }

        return map;
    }

    /// <summary>
    /// The element's keys except its id. The keys of a property's <c>config</c> are moved to the same level and its
    /// options are left out.
    /// </summary>
    private static Dictionary<string, JsonNode?> Flatten(JsonObject property)
    {
        var fields = Plain(property);
        fields.Remove("config");
        if (property["config"] is JsonObject config)
        {
            foreach (var (key, value) in config)
            {
                if (key != OptionsKey)
                    fields[key] = value;
            }
        }

        return fields;
    }

    /// <summary>The element's keys except its id.</summary>
    private static Dictionary<string, JsonNode?> Plain(JsonObject element)
    {
        var fields = new Dictionary<string, JsonNode?>(StringComparer.Ordinal);
        foreach (var (key, value) in element)
        {
            if (key != "id")
                fields[key] = value;
        }

        return fields;
    }

    /// <summary>The fields whose value differs with their values from before. Null when none differs.</summary>
    private static JsonObject? Diff(Dictionary<string, JsonNode?> before, Dictionary<string, JsonNode?> after)
    {
        var fields = new JsonObject();
        foreach (var key in before.Keys.Union(after.Keys, StringComparer.Ordinal))
        {
            before.TryGetValue(key, out var was);
            after.TryGetValue(key, out var now);
            if (Canonical(was) != Canonical(now))
                fields[key] = was?.DeepClone();
        }

        return fields.Count == 0 ? null : fields;
    }

    /// <summary>The text two values are compared by. A missing value and a JSON null are the same.</summary>
    internal static string Canonical(JsonNode? node) => node is null ? "null" : node.ToJsonString();
}
