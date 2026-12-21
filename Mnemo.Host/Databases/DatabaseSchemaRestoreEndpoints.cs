using System.Text.Json;
using System.Text.Json.Nodes;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Routing;
using Microsoft.AspNetCore.Http;
using Mnemo.Core.Services;
using Mnemo.Host.Contracts;
using Mnemo.Host.Contracts.Databases;
using Mnemo.Host.Library;
using Mnemo.Host.Notes;
using Mnemo.Infrastructure.Services.Databases.Model;
using Mnemo.Infrastructure.Services.Databases.Persistence;
using static Mnemo.Infrastructure.Services.Databases.Model.DatabaseNames;

namespace Mnemo.Host.Databases;

/// <summary>
/// <c>POST /api/databases/{id}/schema/restore</c>: puts schema fields back for an undo or a redo. Each
/// change names the fields it sets or clears and the values it expects to find. A change whose
/// expectation fails, whose element is gone, or whose result no longer validates is skipped and reported
/// while the rest apply, in one transaction. Fields a change does not name are never touched, so a key
/// this build does not know stays and another window's edit of another field stays. Only a malformed body
/// is refused. A <c>cells</c> change puts back the cells a type change rewrote. It needs the property to end
/// with the named type, and leaves a cell alone that holds something else by now.
/// </summary>
public static class DatabaseSchemaRestoreEndpoints
{
    private const int MaxChanges = 1000;
    private const int MaxName = 200;
    private const int MaxColor = 32;

    private static readonly string[] ConfigFields = ["format", "decimals", "currency", "unit", "hour12", "default"];
    private static readonly string[] PropertyFields = ["name", "description", "type", "deleted", .. ConfigFields];
    private static readonly string[] OptionFields = ["name", "color", "group", "deleted", SchemaPrevious.AfterOptionId];

    public static void MapDatabaseSchemaRestore(this IEndpointRouteBuilder endpoints)
    {
        endpoints.MapPost("/api/databases/{id}/schema/restore", RestoreAsync)
            .RequireNotesMigrated()
            .RequireLibraryReady();
    }

    private static async Task<IResult> RestoreAsync(
        string id,
        SchemaRestoreDto body,
        IDatabaseStore databases,
        INoteService notes,
        CancellationToken cancellationToken)
    {
        if (body.Changes is not { } changes || changes.Count > MaxChanges || changes.Any(change => change.ValueKind != JsonValueKind.Object))
            return Results.BadRequest(new ErrorDto("invalid_request", $"Send at most {MaxChanges} changes, each an object."));

        var applied = new List<int>();
        var skipped = new List<SchemaRestoreSkipDto>();
        var cells = new List<CellsChange>();
        var updated = await databases.UpdateWithRowsAsync(
            id,
            record => Apply(record, changes, applied, skipped, cells),
            changes.Any(IsCells) ? row => PutCells(row, cells) : null,
            cancellationToken).ConfigureAwait(false);

        if (updated is null)
            return DatabaseEndpoints.UnknownDatabase(id);

        var dto = await DatabaseEndpoints.ToDtoAsync(updated, databases, notes, cancellationToken).ConfigureAwait(false);
        return Results.Ok(new SchemaRestoreResultDto(dto, applied, skipped));
    }

    private static DatabaseRecord? Apply(DatabaseRecord record, IReadOnlyList<JsonElement> changes, List<int> applied, List<SchemaRestoreSkipDto> skipped, List<CellsChange> cells)
    {
        var properties = JsonNode.Parse(DatabaseSchemaCodec.EncodeProperties(record.Properties))!.AsArray();
        var views = JsonNode.Parse(DatabaseSchemaCodec.EncodeViews(record.Views))!.AsArray();
        var title = record.Title;

        // Cells go last, because an undo names them before the type they belong to.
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

    // ---- Cells -------------------------------------------------------------------------------------

    /// <summary>What cells of one property should hold, and what they must hold now, by note id.</summary>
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

    /// <summary>A cell this build may write, or null.</summary>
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

    // ---- Reading a change --------------------------------------------------------------------------

    private static string? Text(JsonObject change, string key) =>
        change[key] is JsonValue value && value.TryGetValue<string>(out var text) ? text : null;

    private static JsonObject? Object(JsonObject change, string key) => change[key] as JsonObject;

    private static JsonObject? Find(JsonArray array, string? id) =>
        id is null ? null : array.OfType<JsonObject>().FirstOrDefault(node => SchemaPrevious.IdOf(node) == id);

    /// <summary>The names in a <c>clear</c> list: empty when absent, null when it is not a list of text.</summary>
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

    /// <summary>The expect, set and clear of a change, or false when one is malformed or names a field outside <paramref name="allowed"/>.</summary>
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

    /// <summary>A null value removes the key: an absent field is reported as null, and undo puts it back as absent.</summary>
    private static void SetOrRemove(JsonObject target, string field, JsonNode? value)
    {
        if (value is null)
            target.Remove(field);
        else
            target[field] = value.DeepClone();
    }

    /// <summary>The property with the option in place of the one it replaces, as the codec would read it.</summary>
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

    // ---- Properties --------------------------------------------------------------------------------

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

        if (value is null)
            target.Remove(field);
        else
            target[field] = value;
    }

    private static string? RestoreProperty(JsonArray properties, JsonObject change)
    {
        if (!ReadFields(change, PropertyFields, out var expect, out var set, out var clear))
            return "invalid";
        if (Find(properties, Text(change, "propertyId")) is not { } property)
            return "deleted";
        if (SchemaPrevious.IdOf(property) == TitlePropertyId)
            return "invalid";
        if (expect.Any(pair => Differs(PropertyField(property, pair.Key), pair.Value)))
            return "changed";

        var copy = (JsonObject)property.DeepClone();
        foreach (var (field, value) in set)
            SetPropertyField(copy, field, value?.DeepClone());
        foreach (var field in clear)
            SetPropertyField(copy, field, null);

        if (!ValidProperty(copy, set.ContainsKey("default") || clear.Contains("default"), set.ContainsKey("description")))
            return "invalid";

        Replace(properties, property, copy);
        return null;
    }

    private static bool ValidProperty(JsonObject property, bool checkDefault, bool checkDescription)
    {
        if (property["name"] is { } name && !IsText(name, MaxName))
            return false;
        if (checkDescription && property["description"] is { } description && !IsText(description, PropertySettings.MaxDescription))
            return false;
        if (property["type"] is not JsonValue type || !type.TryGetValue<string>(out var typeName) || typeName == PropertyTypes.Title || !PropertyTypes.IsKnown(typeName))
            return false;
        if (property["deleted"] is { } deleted && !IsFlag(deleted))
            return false;
        if (checkDefault && PropertyField(property, "default") is { } given)
        {
            var live = given is JsonValue value && value.TryGetValue<string>(out var optionId)
                && SchemaPrevious.OptionList(property).OfType<JsonObject>().Any(option => SchemaPrevious.IdOf(option) == optionId && !IsDeleted(option));
            if (!live)
                return false;
        }

        return DatabaseSchemaCodec.DecodeProperties(new JsonArray(property.DeepClone()).ToJsonString()) is [{ Item: not null }];
    }

    // ---- Options -----------------------------------------------------------------------------------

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

        if ((copy["name"] is { } name && !IsText(name, MaxName))
            || (copy["color"] is { } color && !IsText(color, MaxColor))
            || (copy["group"] is { } group && !(IsText(group, MaxName) && StatusGroups.IsKnown(group.GetValue<string>())))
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

    // ---- Views and the title -----------------------------------------------------------------------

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
        if (views.Count <= 1)
            return "invalid";

        views.Remove(view);
        return null;
    }

    private static string? RestoreTitle(DatabaseRecord record, ref string title, JsonObject change)
    {
        if (record.Placement == PlacementPage || Text(change, "expect") is not { } expected || Text(change, "set") is not { Length: > 0 } next || next.Length > MaxName)
            return "invalid";
        if (title != expected)
            return "changed";

        title = next;
        return null;
    }

    /// <summary>Whether the element still reads as a view. One that fails a rule decodes as raw JSON.</summary>
    private static bool ReadsAsView(JsonObject view) =>
        DatabaseSchemaCodec.DecodeViews(new JsonArray(view.DeepClone()).ToJsonString()) is [{ Item: not null }];
}
