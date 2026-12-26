using System.Text.Json;
using System.Text.Json.Nodes;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Routing;
using Microsoft.AspNetCore.Http;
using Mnemo.Core.Services;
using Mnemo.Host.Contracts.Databases;
using Mnemo.Infrastructure.Services.Databases.Model;
using Mnemo.Infrastructure.Services.Databases.Persistence;
using static Mnemo.Host.Databases.DatabaseRefusals;
using static Mnemo.Infrastructure.Services.Databases.Model.DatabaseNames;

namespace Mnemo.Host.Databases;

/// <summary>
/// Restores schema fields for an undo or a redo in one write. A change names the fields it sets or clears and the
/// values it expects to find. It is skipped and reported when the values differ, when its element is gone or when the
/// result would be invalid. Fields it does not name stay as they are. A <c>cells</c> change restores the cells that a
/// type change rewrote. A cell that holds something else by now is left alone.
/// </summary>
public static class DatabaseSchemaRestoreEndpoints
{
    private const int MaxChanges = 1000;

    private static readonly string[] ConfigFields = ["format", "decimals", "currency", "unit", "hour12", "default"];
    private static readonly string[] PropertyFields = ["name", "description", "type", "deleted", .. ConfigFields];
    private static readonly string[] OptionFields = ["name", "color", "group", "deleted", SchemaPrevious.AfterOptionId];

    public static void MapDatabaseSchemaRestore(this IEndpointRouteBuilder endpoints)
    {
        endpoints.MapPost("/api/databases/{id}/schema/restore", RestoreAsync);
    }

    private static async Task<IResult> RestoreAsync(
        string id,
        SchemaRestoreDto body,
        IDatabaseStore databases,
        INoteService notes,
        CancellationToken cancellationToken)
    {
        if (body.Changes is not { } changes || changes.Count > MaxChanges || changes.Any(change => change.ValueKind != JsonValueKind.Object))
            return Invalid($"Send at most {MaxChanges} changes, each an object.");

        var applied = new List<int>();
        var skipped = new List<SchemaRestoreSkipDto>();
        var cells = new List<CellsChange>();
        var updated = await databases.UpdateWithChangeAsync(
            id,
            record => new DatabaseRowsChange(Apply(record, changes, applied, skipped, cells), changes.Any(IsCells) ? row => PutCells(row, cells) : null),
            cancellationToken).ConfigureAwait(false);

        if (updated is null)
            return UnknownDatabase(id);

        var dto = await DatabaseEndpoints.ToDtoAsync(updated, databases, notes, cancellationToken).ConfigureAwait(false);
        return Results.Ok(new SchemaRestoreResultDto(dto, applied, skipped));
    }

    private static DatabaseRecord? Apply(DatabaseRecord record, IReadOnlyList<JsonElement> changes, List<int> applied, List<SchemaRestoreSkipDto> skipped, List<CellsChange> cells)
    {
        var properties = JsonNode.Parse(DatabaseSchemaCodec.EncodeProperties(record.Properties))!.AsArray();
        var views = JsonNode.Parse(DatabaseSchemaCodec.EncodeViews(record.Views))!.AsArray();
        var title = record.Title;

        // Cells go last because an undo lists them before the type they belong to.
        foreach (var index in Enumerable.Range(0, changes.Count).OrderBy(index => IsCells(changes[index])))
        {
            var change = JsonNode.Parse(changes[index].GetRawText())!.AsObject();
            var reason = Text(change, "kind") switch
            {
                "property" => RestoreProperty(properties, change),
                "option" => RestoreOption(properties, change),
                "view" => RestoreView(views, change),
                "view-insert" => InsertView(views, change),
                "view-remove" => RemoveView(views, change),
                "title" => RestoreTitle(record, ref title, change),
                "cells" => RestoreCells(properties, change, cells),
                _ => "invalid",
            };
            if (reason is null)
                applied.Add(index);
            else
                skipped.Add(new SchemaRestoreSkipDto(index, reason));
        }

        if (applied.Count == 0)
            return null;

        return record with
        {
            Title = title,
            Properties = DatabaseSchemaCodec.DecodeProperties(properties.ToJsonString()),
            Views = DatabaseSchemaCodec.DecodeViews(views.ToJsonString()),
        };
    }

    /// <summary>What the cells of one property should hold and what they must hold now, by note id.</summary>
    private sealed record CellsChange(string PropertyId, IReadOnlyDictionary<string, (string Expect, CellValue Set)> Cells);

    private static bool IsCells(JsonElement change) =>
        change.TryGetProperty("kind", out var kind) && kind.ValueKind == JsonValueKind.String && kind.ValueEquals("cells");

    private static string? RestoreCells(JsonArray properties, JsonObject change, List<CellsChange> into)
    {
        if (Text(change, "propertyId") is not { } propertyId || Object(change, "expect") is not { } expect || Object(change, "set") is not { } set)
            return "invalid";
        if (Find(properties, propertyId) is not { } property)
            return "deleted";
        if (Text(property, "type") is not { } type || type != Text(change, "type"))
            return "changed";

        var cells = new Dictionary<string, (string Expect, CellValue Set)>(set.Count, StringComparer.Ordinal);
        foreach (var (noteId, node) in set)
        {
            if (Cell(expect[noteId]) is not { } from || Cell(node) is not { } to)
                return "invalid";
            cells[noteId] = (CellValueCodec.Normalize(from)!, to);
        }

        into.Add(new CellsChange(propertyId, cells));
        return null;
    }

    /// <summary>A cell this version can write, or null.</summary>
    private static CellValue? Cell(JsonNode? node) =>
        node is JsonObject
        && CellValueCodec.Decode(JsonSerializer.SerializeToElement(node)) is { } cell and not (RefCell or RawCell)
        && CellValueCodec.Normalize(cell) is not null
            ? cell
            : null;

    private static Dictionary<string, CellValue>? PutCells(DatabaseRow row, List<CellsChange> changes)
    {
        Dictionary<string, CellValue>? next = null;
        foreach (var change in changes)
        {
            if (!change.Cells.TryGetValue(row.NoteId, out var cell) || CellValueCodec.Normalize(row.Values.GetValueOrDefault(change.PropertyId)) != cell.Expect)
                continue;
            next ??= new Dictionary<string, CellValue>(row.Values, StringComparer.Ordinal);
            next[change.PropertyId] = cell.Set;
        }

        return next;
    }

    private static string? Text(JsonObject change, string key) =>
        change[key] is JsonValue value && value.TryGetValue<string>(out var text) ? text : null;

    private static JsonObject? Object(JsonObject change, string key) => change[key] as JsonObject;

    private static JsonObject? Find(JsonArray array, string? id) =>
        id is null ? null : array.OfType<JsonObject>().FirstOrDefault(node => SchemaPrevious.IdOf(node) == id);

    /// <summary>
    /// The names in a <c>clear</c> list. Empty when the list is absent and null when it is not a list of text.
    /// </summary>
    private static List<string>? Clear(JsonObject change)
    {
        if (change["clear"] is null)
            return [];
        if (change["clear"] is not JsonArray list)
            return null;
        var names = new List<string>(list.Count);
        foreach (var item in list)
        {
            if (item is not JsonValue value || !value.TryGetValue<string>(out var name))
                return null;
            names.Add(name);
        }

        return names;
    }

    /// <summary>
    /// Reads the expect, set and clear of a change. False when one is malformed or names a field outside
    /// <paramref name="allowed"/>.
    /// </summary>
    private static bool ReadFields(JsonObject change, string[] allowed, out JsonObject expect, out JsonObject set, out List<string> clear)
    {
        expect = Object(change, "expect")!;
        set = Object(change, "set")!;
        clear = Clear(change)!;
        return expect is not null && set is not null && clear is not null
            && expect.Concat(set).Select(pair => pair.Key).Concat(clear).All(allowed.Contains);
    }

    private static bool IsText(JsonNode? node, int max) => node is JsonValue value && value.TryGetValue<string>(out var text) && text.Length <= max;

    private static bool IsDeleted(JsonObject element) => element["deleted"] is JsonValue value && value.TryGetValue<bool>(out var flag) && flag;

    /// <summary>A null value removes the key because a field that was absent is reported as null.</summary>
    private static void SetOrRemove(JsonObject target, string field, JsonNode? value)
    {
        if (value is null)
            target.Remove(field);
        else
            target[field] = value.DeepClone();
    }

    /// <summary>The property with the option swapped for the one it replaces, as the codec would read it.</summary>
    private static JsonNode OptionHolder(JsonObject property, JsonObject option)
    {
        var holder = (JsonObject)property.DeepClone();
        var options = SchemaPrevious.OptionConfig(holder)!["options"]!.AsArray();
        var at = options.ToList().FindIndex(node => SchemaPrevious.IdOf(node) == SchemaPrevious.IdOf(option));
        options[at] = option.DeepClone();
        return holder;
    }

    private static bool IsFlag(JsonNode? node) => node is JsonValue value && value.TryGetValue<bool>(out _);

    private static void Replace(JsonArray array, JsonObject current, JsonObject next) => array[array.IndexOf(current)] = next;

    private static bool Differs(JsonNode? current, JsonNode? expected) => SchemaPrevious.Canonical(current) != SchemaPrevious.Canonical(expected);

    private static JsonNode? PropertyField(JsonObject property, string field) =>
        ConfigFields.Contains(field) ? (property["config"] as JsonObject)?[field] : property[field];

    private static void SetPropertyField(JsonObject property, string field, JsonNode? value)
    {
        var target = property;
        if (ConfigFields.Contains(field))
        {
            target = property["config"] as JsonObject ?? new JsonObject();
            property["config"] = target;
        }

        SetOrRemove(target, field, value);
    }

    private static string? RestoreProperty(JsonArray properties, JsonObject change)
    {
        if (!ReadFields(change, PropertyFields, out var expect, out var set, out var clear))
            return "invalid";
        if (Find(properties, Text(change, "propertyId")) is not { } property)
            return "deleted";
        if (expect.Any(pair => Differs(PropertyField(property, pair.Key), pair.Value)))
            return "changed";

        var copy = (JsonObject)property.DeepClone();
        foreach (var (field, value) in set)
            SetPropertyField(copy, field, value);
        foreach (var field in clear)
            SetPropertyField(copy, field, null);

        if (change.ContainsKey("statusOptionIds") && RestoreStatusGroups(copy, change, expect, set) is { } refusal)
            return refusal;
        if (!ValidProperty(copy, [.. set.Select(pair => pair.Key), .. clear]))
            return "invalid";

        Replace(properties, property, copy);
        return null;
    }

    private static string? RestoreStatusGroups(JsonObject copy, JsonObject change, JsonObject expect, JsonObject set)
    {
        if (Text(expect, "type") is not { } from || Text(set, "type") is not { } to
            || (from == PropertyTypes.Status) == (to == PropertyTypes.Status)
            || change["statusOptionIds"] is not JsonArray ids || ids.Count == 0)
            return "invalid";

        var pending = new HashSet<string>(StringComparer.Ordinal);
        foreach (var node in ids)
        {
            if (node is not JsonValue value || !value.TryGetValue<string>(out var id) || !pending.Add(id))
                return "invalid";
        }

        // Work on the property copy so a later edit to any group also vetoes the type change.
        foreach (var option in SchemaPrevious.OptionList(copy).OfType<JsonObject>())
        {
            if (SchemaPrevious.IdOf(option) is not { } id || !pending.Remove(id))
                continue;
            if (to == PropertyTypes.Status)
            {
                if (option["group"] is not null)
                    return "changed";
                option["group"] = StatusGroups.Todo;
            }
            else
            {
                if (Text(option, "group") != StatusGroups.Todo)
                    return "changed";
                option.Remove("group");
            }
        }

        return pending.Count == 0 ? null : "deleted";
    }

    private static bool ValidProperty(JsonObject property, IReadOnlyCollection<string> changed)
    {
        // The edit route only lets the name of the Name property change. It also keeps the settings of a type this
        // version does not know. The same applies here.
        if (SchemaPrevious.IdOf(property) == TitlePropertyId && changed.Any(field => field != "name"))
            return false;
        if (changed.Any(field => field == "type" || ConfigFields.Contains(field))
            && (Text(property, "type") is not { } type || type == PropertyTypes.Title || !PropertyTypes.IsKnown(type)))
            return false;
        if (property["name"] is { } name && !IsText(name, DatabaseLimits.Name))
            return false;
        if (changed.Contains("description") && property["description"] is { } description && !IsText(description, PropertySettings.MaxDescription))
            return false;
        if (property["deleted"] is { } deleted && !IsFlag(deleted))
            return false;
        if (changed.Contains("default") && PropertyField(property, "default") is { } given)
        {
            var live = given is JsonValue value && value.TryGetValue<string>(out var optionId)
                && SchemaPrevious.OptionList(property).OfType<JsonObject>().Any(option => SchemaPrevious.IdOf(option) == optionId && !IsDeleted(option));
            if (!live)
                return false;
        }

        return DatabaseSchemaCodec.DecodeProperties(new JsonArray(property.DeepClone()).ToJsonString()) is [{ Item: not null }];
    }

    private static string? RestoreOption(JsonArray properties, JsonObject change)
    {
        if (!ReadFields(change, OptionFields, out var expect, out var set, out var clear))
            return "invalid";
        if (Find(properties, Text(change, "propertyId")) is not { } property
            || SchemaPrevious.OptionConfig(property)?["options"] is not JsonArray options
            || Find(options, Text(change, "optionId")) is not { } option)
            return "deleted";

        foreach (var (field, expected) in expect)
        {
            var current = field == SchemaPrevious.AfterOptionId ? PredecessorOf(options, option) : option[field];
            if (Differs(current, expected))
                return "changed";
        }

        var copy = (JsonObject)option.DeepClone();
        foreach (var (field, value) in set.Where(pair => pair.Key != SchemaPrevious.AfterOptionId))
            SetOrRemove(copy, field, value);
        foreach (var field in clear.Where(field => field != SchemaPrevious.AfterOptionId))
            copy.Remove(field);

        if ((copy["name"] is { } name && !IsText(name, DatabaseLimits.Name))
            || (copy["color"] is { } color && !IsText(color, DatabaseLimits.Color))
            || (copy["group"] is { } group && !(IsText(group, DatabaseLimits.Name) && StatusGroups.IsKnown(group.GetValue<string>())))
            || (copy["deleted"] is { } deleted && !IsFlag(deleted))
            || DatabaseSchemaCodec.DecodeProperties(new JsonArray(OptionHolder(property, copy)).ToJsonString()) is not [{ Item: not null }])
            return "invalid";

        var moves = set.ContainsKey(SchemaPrevious.AfterOptionId) || clear.Contains(SchemaPrevious.AfterOptionId);
        var afterId = set[SchemaPrevious.AfterOptionId] is JsonValue after && after.TryGetValue<string>(out var id) ? id : null;
        if (moves && afterId is not null && (afterId == SchemaPrevious.IdOf(option) || Find(options, afterId) is null))
            return "invalid";

        var at = options.IndexOf(option);
        options[at] = copy;
        if (moves)
        {
            options.RemoveAt(at);
            options.Insert(afterId is null ? 0 : options.IndexOf(Find(options, afterId)) + 1, copy);
        }

        return null;
    }

    private static JsonNode? PredecessorOf(JsonArray options, JsonObject option)
    {
        var at = options.IndexOf(option);
        return at <= 0 ? null : SchemaPrevious.IdOf(options[at - 1]);
    }

    private static string? RestoreView(JsonArray views, JsonObject change)
    {
        var expect = Object(change, "expect");
        var set = Object(change, "set");
        var clear = Clear(change);
        if (expect is null || set is null || clear is null || set.ContainsKey("id") || clear.Contains("id"))
            return "invalid";
        if (Find(views, Text(change, "viewId")) is not { } view)
            return "deleted";
        if (expect.Any(pair => Differs(view[pair.Key], pair.Value)))
            return "changed";

        var copy = (JsonObject)view.DeepClone();
        foreach (var (field, value) in set)
            SetOrRemove(copy, field, value);
        foreach (var field in clear)
            copy.Remove(field);
        if (!ReadsAsView(copy))
            return "invalid";

        Replace(views, view, copy);
        return null;
    }

    private static string? InsertView(JsonArray views, JsonObject change)
    {
        if (Object(change, "view") is not { } view || SchemaPrevious.IdOf(view) is not { } id
            || change["index"] is not JsonValue index || !index.TryGetValue<int>(out var at) || !ReadsAsView(view))
            return "invalid";
        if (Find(views, id) is not null)
            return "changed";

        views.Insert(Math.Clamp(at, 0, views.Count), view.DeepClone());
        return null;
    }

    private static string? RemoveView(JsonArray views, JsonObject change)
    {
        if (Object(change, "expect") is not { } expect)
            return "invalid";
        if (Find(views, Text(change, "viewId")) is not { } view)
            return "deleted";
        if (expect.Any(pair => Differs(view[pair.Key], pair.Value)))
            return "changed";
        if (!DatabaseSchemaEndpoints.HasViewToShow(DatabaseSchemaCodec.DecodeViews(new JsonArray([.. views.Where(other => other != view).Select(other => other?.DeepClone())]).ToJsonString())))
            return "invalid";

        views.Remove(view);
        return null;
    }

    private static string? RestoreTitle(DatabaseRecord record, ref string title, JsonObject change)
    {
        if (record.Placement == PlacementPage || Text(change, "expect") is not { } expected || Text(change, "set") is not { } next)
            return "invalid";
        if (title != expected)
            return "changed";

        title = next;
        return null;
    }

    /// <summary>Whether this version can read the element as a view.</summary>
    private static bool ReadsAsView(JsonObject view) =>
        DatabaseSchemaCodec.DecodeViews(new JsonArray(view.DeepClone()).ToJsonString()) is [{ Item: not null }];
}
