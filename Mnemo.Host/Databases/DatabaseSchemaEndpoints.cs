using System.Text.Json;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;
using Mnemo.Core.Identity;
using Mnemo.Core.Services;
using Mnemo.Host.Contracts;
using Mnemo.Host.Contracts.Databases;
using Mnemo.Host.Library;
using Mnemo.Host.Notes;
using Mnemo.Infrastructure.Services.Databases.Model;
using Mnemo.Infrastructure.Services.Databases.Persistence;
using static Mnemo.Host.Contracts.Input;
using static Mnemo.Infrastructure.Services.Databases.Model.DatabaseNames;

namespace Mnemo.Host.Databases;

/// <summary>
/// Adding, changing and ordering the properties of a database and the options of its select, multi and
/// status properties. Every route is one <see cref="IDatabaseStore.UpdateAsync"/> call, except an edit that
/// can retype a property to an option type, which is one <see cref="IDatabaseStore.UpdateFromRowsAsync"/>
/// call. Either copies the element list and changes only the element it names, so a sibling this build cannot read stays as it
/// was stored and the edited element keeps the keys this build does not know. A body names exactly what
/// changes: <c>set</c> for values and <c>clear</c> for keys to remove. Every route answers with the whole
/// database.
/// </summary>
public static partial class DatabaseSchemaEndpoints
{
    private const int MaxName = 200;
    private const int MaxColor = 32;

    /// <summary>
    /// Where new ids come from. Null draws at random. A test sets it to force collisions, and the
    /// generator still skips every id already taken.
    /// </summary>
    internal static Func<int, string>? CandidateSource { get; set; }

    public static void MapDatabaseSchema(this IEndpointRouteBuilder endpoints)
    {
        endpoints.MapPost("/api/databases/{id}/properties", AddPropertyAsync)
            .RequireNotesMigrated().RequireLibraryReady();
        endpoints.MapPost("/api/databases/{id}/properties/{propertyId}/duplicate", DuplicatePropertyAsync)
            .RequireNotesMigrated().RequireLibraryReady();
        endpoints.MapPut("/api/databases/{id}/properties/{propertyId}", EditPropertyAsync)
            .RequireNotesMigrated().RequireLibraryReady();
        endpoints.MapDelete("/api/databases/{id}/properties/{propertyId}", DeletePropertyAsync)
            .RequireNotesMigrated().RequireLibraryReady();
        endpoints.MapPost("/api/databases/{id}/properties/{propertyId}/options", AddOptionAsync)
            .RequireNotesMigrated().RequireLibraryReady();
        endpoints.MapPut("/api/databases/{id}/properties/{propertyId}/options/{optionId}", EditOptionAsync)
            .RequireNotesMigrated().RequireLibraryReady();
        endpoints.MapPut("/api/databases/{id}/properties/{propertyId}/options/{optionId}/position", MoveOptionAsync)
            .RequireNotesMigrated().RequireLibraryReady();
        endpoints.MapDatabaseViews();
    }

    // ---- Finding elements --------------------------------------------------------------------------

    internal enum FoundKind
    {
        Missing,
        Item,
        Raw,
    }

    internal readonly record struct Found(int Index, FoundKind Kind);

    /// <summary>
    /// Where the element with this id sits: the first match in array order, whether it decoded or is raw
    /// JSON that carries the id.
    /// </summary>
    internal static Found Find<T>(IReadOnlyList<Element<T>> elements, string id, Func<T, string> idOf) where T : class
    {
        for (var i = 0; i < elements.Count; i++)
        {
            var element = elements[i];
            if (element.Item is { } item)
            {
                if (idOf(item) == id)
                    return new Found(i, FoundKind.Item);
                continue;
            }

            if (element.Raw is { ValueKind: JsonValueKind.Object } raw
                && raw.TryGetProperty("id", out var rawId)
                && rawId.ValueKind == JsonValueKind.String
                && rawId.GetString() == id)
            {
                return new Found(i, FoundKind.Raw);
            }
        }

        return new Found(-1, FoundKind.Missing);
    }

    // ---- Outcomes ----------------------------------------------------------------------------------

    /// <summary>What an edit decided inside the store's callback: the changed record, or a refusal.</summary>
    private readonly record struct Outcome(DatabaseRecord? Record, IResult? Refusal)
    {
        /// <summary>The view to give another view's row order with the change, or null.</summary>
        public ViewOrderCopy? Order { get; init; }

        public static Outcome Changed(DatabaseRecord record) => new(record, null);

        public static Outcome Refused(IResult refusal) => new(null, refusal);
    }

    private static IResult Invalid(string message) =>
        Results.BadRequest(new ErrorDto("invalid_request", message));

    private static IResult UnknownProperty(string id) =>
        Results.NotFound(new ErrorDto("unknown_property", $"No property '{id}' in that database."));

    private static IResult UnknownOption(string id) =>
        Results.NotFound(new ErrorDto("unknown_option", $"No option '{id}' on that property."));

    private static IResult UnknownView(string id) =>
        Results.NotFound(new ErrorDto("unknown_view", $"No view '{id}' in that database."));

    private static IResult ReadOnlyElement(string id) =>
        Results.BadRequest(new ErrorDto("database_element_readonly", $"'{id}' was written by a newer version and cannot be changed here."));

    private static IResult PropertyType(string message) =>
        Results.BadRequest(new ErrorDto("database_property_type", message));

    private static IResult Reserved() =>
        Results.BadRequest(new ErrorDto("database_property_reserved", "The Name property cannot be retyped or deleted."));

    private static bool IsOptionType(string? type) =>
        type is PropertyTypes.Select or PropertyTypes.Multi or PropertyTypes.Status;

    /// <summary>
    /// Runs one edit as one store write. The callback returns null when it refuses, and the refusal is
    /// answered in place of the database. It never throws or calls a store.
    /// </summary>
    private static async Task<IResult> EditAsync(
        string id,
        Func<DatabaseRecord, Outcome> change,
        IDatabaseStore databases,
        INoteService notes,
        CancellationToken cancellationToken,
        Func<DatabaseRow, IReadOnlyDictionary<string, CellValue>?>? changeValues = null)
    {
        IResult? refusal = null;
        DatabaseRecord? before = null;
        var updated = await databases.UpdateWithChangeAsync(id, current =>
        {
            refusal = null;
            before = current;
            var outcome = change(current);
            refusal = outcome.Refusal;
            return refusal is null ? new DatabaseRowsChange(outcome.Record, changeValues) { Order = outcome.Order } : null;
        }, cancellationToken).ConfigureAwait(false);

        return await AnswerAsync(id, refusal, before, updated, databases, notes, cancellationToken).ConfigureAwait(false);
    }

    /// <summary>
    /// Like <see cref="EditAsync"/>, for an edit that decides from the cells of every row and rewrites
    /// them in the same write. Rows reach the callback in sort key order.
    /// </summary>
    private static async Task<IResult> EditFromRowsAsync(
        string id,
        Func<DatabaseRecord, IReadOnlyList<DatabaseRow>, (Outcome Outcome, Func<DatabaseRow, IReadOnlyDictionary<string, CellValue>?>? ChangeValues)> change,
        IDatabaseStore databases,
        INoteService notes,
        CancellationToken cancellationToken)
    {
        IResult? refusal = null;
        DatabaseRecord? before = null;
        var cells = new SchemaPrevious.Cells();
        var updated = await databases.UpdateFromRowsAsync(id, (current, rows) =>
        {
            before = current;
            var (outcome, changeValues) = change(current, rows);
            refusal = outcome.Refusal;
            return refusal is null ? new DatabaseRowsChange(outcome.Record, changeValues is null ? null : cells.Watch(changeValues)) : null;
        }, cancellationToken).ConfigureAwait(false);

        return await AnswerAsync(id, refusal, before, updated, databases, notes, cancellationToken, cells).ConfigureAwait(false);
    }

    /// <summary>Answers with the database and, under <c>previous</c>, the stored values the edit replaced.</summary>
    private static async Task<IResult> AnswerAsync(
        string id,
        IResult? refusal,
        DatabaseRecord? before,
        DatabaseRecord? updated,
        IDatabaseStore databases,
        INoteService notes,
        CancellationToken cancellationToken,
        SchemaPrevious.Cells? cells = null)
    {
        if (refusal is not null)
            return refusal;
        if (updated is null)
            return DatabaseEndpoints.UnknownDatabase(id);

        var dto = await DatabaseEndpoints.ToDtoAsync(updated, databases, notes, cancellationToken).ConfigureAwait(false);
        return Results.Ok(before is not null && SchemaPrevious.Describe(before, updated, cells) is { } previous
            ? dto with { Previous = JsonSerializer.SerializeToElement(previous) }
            : dto);
    }

    // ---- Reading a body ----------------------------------------------------------------------------

    private static IResult? CheckKeys(
        Dictionary<string, JsonElement>? set,
        IReadOnlyList<string>? clear,
        string[] setKeys,
        string[] clearKeys)
    {
        if (set is not null)
        {
            foreach (var (key, value) in set)
            {
                if (!setKeys.Contains(key))
                    return Invalid($"'{key}' cannot be set here.");
                if (value.ValueKind == JsonValueKind.Null)
                    return Invalid($"'{key}' is null. Use clear to remove a value.");
            }
        }

        foreach (var key in clear ?? [])
        {
            if (!clearKeys.Contains(key))
                return Invalid($"'{key}' cannot be cleared here.");
        }

        return null;
    }

    private static IResult? ReadText(Dictionary<string, JsonElement>? set, string key, int max, out string? value)
    {
        value = null;
        if (set is null || !set.TryGetValue(key, out var element))
            return null;
        if (element.ValueKind != JsonValueKind.String || element.GetString() is not { } text)
            return Invalid($"'{key}' must be text.");
        if (text.Length > max)
            return Invalid($"'{key}' is longer than {max} characters.");

        value = text;
        return null;
    }

    private static IResult? ReadFlag(Dictionary<string, JsonElement>? set, string key, out bool? value)
    {
        value = null;
        if (set is null || !set.TryGetValue(key, out var element))
            return null;
        if (element.ValueKind is not (JsonValueKind.True or JsonValueKind.False))
            return Invalid($"'{key}' must be true or false.");

        value = element.GetBoolean();
        return null;
    }

    private static IResult? CheckName(string? name, string what)
    {
        if (name is null)
            return Invalid($"{what} needs a name, which may be empty.");
        return name.Length > MaxName ? Invalid($"A name is longer than {MaxName} characters.") : null;
    }

    private static IResult? CheckColor(string? color) =>
        color is { Length: > MaxColor } ? Invalid($"A color is longer than {MaxColor} characters.") : null;

    private static IResult? CheckGroupValue(string? group) =>
        group is not null && !StatusGroups.IsKnown(group) ? Invalid("A group is todo, doing or done.") : null;

    /// <summary>A status option needs a group, and an option of another type has none.</summary>
    private static IResult? CheckGroupFits(string? type, string? group)
    {
        if (type == PropertyTypes.Status)
            return group is null ? Invalid("A status option needs a group.") : null;
        return group is null ? null : Invalid("Only a status option has a group.");
    }

    private static IResult? CheckNewOption(NewDatabaseOptionDto? option)
    {
        if (option is null)
            return Invalid("An option is empty.");
        return CheckName(option.Name, "An option") ?? CheckColor(option.Color) ?? CheckGroupValue(option.Group);
    }

    private static IResult? ReadNewOptions(Dictionary<string, JsonElement>? set, out List<NewDatabaseOptionDto>? options)
    {
        options = null;
        if (set is null || !set.TryGetValue("options", out var element))
            return null;
        if (element.ValueKind != JsonValueKind.Array)
            return Invalid("'options' must be a list.");

        var read = new List<NewDatabaseOptionDto>();
        foreach (var entry in element.EnumerateArray())
        {
            if (entry.ValueKind != JsonValueKind.Object)
                return Invalid("An option must be an object.");

            string? name = null;
            string? color = null;
            string? group = null;
            foreach (var field in entry.EnumerateObject())
            {
                if (field.Name is not ("name" or "color" or "group"))
                    return Invalid($"An option has no '{field.Name}'.");
                if (field.Value.ValueKind == JsonValueKind.Null)
                    continue;
                if (field.Value.ValueKind != JsonValueKind.String)
                    return Invalid($"An option's '{field.Name}' must be text.");

                var text = field.Value.GetString();
                switch (field.Name)
                {
                    case "name":
                        name = text;
                        break;
                    case "color":
                        color = text;
                        break;
                    default:
                        group = text;
                        break;
                }
            }

            var option = new NewDatabaseOptionDto(name, color, group);
            if (CheckNewOption(option) is { } refusal)
                return refusal;
            read.Add(option);
        }

        options = read;
        return null;
    }

    // ---- Minting -----------------------------------------------------------------------------------

    /// <summary>Every id the database uses, raw elements included, and the reserved Name id.</summary>
    private static HashSet<string> TakenIds(DatabaseRecord record)
    {
        var taken = DatabaseSchemaCodec.CollectIds(record.Properties, record.Views);
        taken.Add(TitlePropertyId);
        return taken;
    }

    private static string Mint(HashSet<string> taken)
    {
        var id = new SidGenerator(CandidateSource).Next(taken, ItemIdLength);
        taken.Add(id);
        return id;
    }

    /// <summary>The new options, minted against <paramref name="taken"/>, or a refusal when a group does not fit the type.</summary>
    private static IResult? MintOptions(
        IReadOnlyList<NewDatabaseOptionDto> requested,
        string? type,
        HashSet<string> taken,
        List<Element<SelectOption>> into)
    {
        foreach (var option in requested)
        {
            if (CheckGroupFits(type, option.Group) is { } refusal)
                return refusal;
        }

        foreach (var option in requested)
        {
            into.Add(Element<SelectOption>.Of(new SelectOption(Mint(taken))
            {
                Name = option.Name,
                Color = option.Color,
                Group = option.Group,
            }));
        }

        return null;
    }

    // ---- Properties --------------------------------------------------------------------------------

    /// <summary>What a view with no visible list shows: the live properties in order, the Name property first.</summary>
    private static List<string> ShownWithoutList(IReadOnlyList<Element<DatabaseProperty>> properties)
    {
        var live = properties.Where(e => e.Item is { Deleted: not true }).Select(e => e.Item!.Id).ToList();
        return [.. live.Where(i => i == TitlePropertyId), .. live.Where(i => i != TitlePropertyId)];
    }

    /// <summary>The views once a new property shows in one of them, right after another property, first or last, and in no other.</summary>
    private static List<Element<DatabaseView>> ShownOnlyIn(DatabaseRecord record, string viewId, string propertyId, string? afterId, bool atStart)
    {
        var views = new List<Element<DatabaseView>>(record.Views);
        var index = Find(record.Views, viewId, v => v.Id).Index;

        // A view with no visible list shows every property, so the others pin what they showed.
        var shownBefore = ShownWithoutList(record.Properties);
        for (var i = 0; i < views.Count; i++)
        {
            if (i != index && views[i].Item is { Visible: null } other)
                views[i] = Element<DatabaseView>.Of(other with { Visible = shownBefore });
        }

        var view = record.Views[index].Item!;
        var shown = new List<string>(view.Visible ?? shownBefore);
        var after = afterId is null ? -1 : shown.IndexOf(afterId);
        var place = atStart ? 0 : after < 0 ? shown.Count : after + 1;
        // Without a list the new property shows last, so only another place needs one.
        if (view.Visible is not null || place < shown.Count)
        {
            shown.Insert(place, propertyId);
            views[index] = Element<DatabaseView>.Of(view with { Visible = shown });
        }

        return views;
    }

    private static async Task<IResult> AddPropertyAsync(
        string id,
        AddDatabasePropertyDto body,
        IDatabaseStore databases,
        INoteService notes,
        CancellationToken cancellationToken)
    {
        if (CheckName(body.Name, "A property") is { } nameRefusal)
            return nameRefusal;

        var type = Blank(body.Type);
        if (type is null)
            return Invalid("A property needs a type.");
        if (type == PropertyTypes.Title || !PropertyTypes.IsKnown(type))
            return PropertyType($"'{type}' is not a type a new property can have.");

        var options = body.Options ?? [];
        if (options.Count > 0 && !IsOptionType(type))
            return PropertyType("Only a select, multi or status property has options.");
        foreach (var option in options)
        {
            if (CheckNewOption(option) is { } refusal)
                return refusal;
            if (CheckGroupFits(type, option.Group) is { } fit)
                return fit;
        }

        var viewId = Blank(body.ViewId);
        var afterId = Blank(body.AfterPropertyId);
        var atStart = body.AtStart == true;
        if (atStart && afterId is not null)
            return Invalid("A property goes at the start or after another property, not both.");
        if (atStart && viewId is null)
            return Invalid("A property at the start needs the view it is added from.");
        var name = body.Name!;

        return await EditAsync(id, record =>
        {
            if (viewId is not null && ViewTarget(record, viewId).Refusal is { } viewRefusal)
                return Outcome.Refused(viewRefusal);

            var taken = TakenIds(record);
            var propertyId = Mint(taken);
            var config = new PropertyConfig();
            if (IsOptionType(type))
            {
                var minted = new List<Element<SelectOption>>();
                if (MintOptions(options, type, taken, minted) is { } refusal)
                    return Outcome.Refused(refusal);
                config = config with { Options = minted };
            }

            var properties = new List<Element<DatabaseProperty>>(record.Properties);
            properties.Add(Element<DatabaseProperty>.Of(new DatabaseProperty(propertyId)
            {
                Name = name,
                Type = type,
                Config = config,
            }));

            var views = viewId is null ? record.Views : ShownOnlyIn(record, viewId, propertyId, afterId, atStart);
            return Outcome.Changed(record with { Properties = properties, Views = views });
        }, databases, notes, cancellationToken).ConfigureAwait(false);
    }

    /// <summary>
    /// Copies a property and its values, right after the original. Its options get ids of their own, which the
    /// copied values and the default follow. A value this version cannot read, or that names an option it cannot
    /// read, is left out of the copy.
    /// </summary>
    private static async Task<IResult> DuplicatePropertyAsync(
        string id,
        string propertyId,
        DuplicateDatabasePropertyDto body,
        IDatabaseStore databases,
        INoteService notes,
        CancellationToken cancellationToken)
    {
        if (CheckName(body.Name, "A property") is { } nameRefusal)
            return nameRefusal;
        var viewId = Blank(body.ViewId);

        return await EditFromRowsAsync(id, (record, _) =>
        {
            var found = Find(record.Properties, propertyId, p => p.Id);
            if (found.Kind == FoundKind.Missing)
                return (Outcome.Refused(UnknownProperty(propertyId)), null);
            if (found.Kind == FoundKind.Raw)
                return (Outcome.Refused(ReadOnlyElement(propertyId)), null);
            var source = record.Properties[found.Index].Item!;
            if (source.Id == TitlePropertyId)
                return (Outcome.Refused(Invalid("The Name property cannot be copied.")), null);
            if (!PropertyTypes.IsKnown(source.Type))
                return (Outcome.Refused(ReadOnlyElement(propertyId)), null);
            if (source.Deleted == true)
                return (Outcome.Refused(UnknownProperty(propertyId)), null);
            if (viewId is not null && ViewTarget(record, viewId).Refusal is { } viewRefusal)
                return (Outcome.Refused(viewRefusal), null);

            var taken = TakenIds(record);
            var copyId = Mint(taken);
            var optionIds = new Dictionary<string, string>(StringComparer.Ordinal);
            var options = new List<Element<SelectOption>>();
            foreach (var option in (source.Config?.Options ?? []).Select(element => element.Item).OfType<SelectOption>())
            {
                if (option.Deleted == true || !optionIds.TryAdd(option.Id, Mint(taken)))
                    continue;
                options.Add(Element<SelectOption>.Of(option with { Id = optionIds[option.Id] }));
            }

            var config = source.Config;
            if (config is not null)
            {
                config = config with
                {
                    Options = config.Options is null ? null : options,
                    Default = config.Default is { } chosen ? optionIds.GetValueOrDefault(chosen) : null,
                };
            }

            var properties = new List<Element<DatabaseProperty>>(record.Properties);
            properties.Insert(found.Index + 1, Element<DatabaseProperty>.Of(source with { Id = copyId, Name = body.Name, Config = config }));
            var views = viewId is null ? record.Views : ShownOnlyIn(record, viewId, copyId, propertyId, atStart: false);

            CellValue? Copy(CellValue value) => value switch
            {
                RawCell => null,
                OptionCell cell => optionIds.TryGetValue(cell.OptionId, out var option) ? cell with { OptionId = option } : null,
                MultiCell cell when cell.OptionIds.Where(optionIds.ContainsKey).Select(option => optionIds[option]).ToList() is { Count: > 0 } kept => cell with { OptionIds = kept },
                MultiCell => null,
                _ => value,
            };
            return (Outcome.Changed(record with { Properties = properties, Views = views }), row =>
                row.Values.TryGetValue(propertyId, out var value) && Copy(value) is { } copied
                    ? new Dictionary<string, CellValue>(row.Values) { [copyId] = copied }
                    : null);
        }, databases, notes, cancellationToken).ConfigureAwait(false);
    }

    /// <summary>Reads <c>decimals</c>: a whole number from 0 to 5.</summary>
    private static IResult? ReadDecimals(Dictionary<string, JsonElement>? set, out int? value)
    {
        value = null;
        if (set is null || !set.TryGetValue("decimals", out var element))
            return null;
        if (element.ValueKind != JsonValueKind.Number || !element.TryGetInt32(out var places)
            || places is < PropertySettings.MinDecimals or > PropertySettings.MaxDecimals)
        {
            return Invalid($"'decimals' must be a whole number from {PropertySettings.MinDecimals} to {PropertySettings.MaxDecimals}.");
        }

        value = places;
        return null;
    }

    /// <summary>
    /// Changes one property. <c>set</c> takes <c>name</c>, <c>type</c>, <c>deleted</c>, <c>options</c> (to
    /// append), <c>description</c>, <c>format</c>, <c>decimals</c>, <c>currency</c>, <c>unit</c>,
    /// <c>hour12</c> and <c>default</c>; <c>clear</c> takes the last seven. A description is one line of at
    /// most 280 characters, on any property but the title. A format must be in the vocabulary of the property's
    /// type after the edit (number: plain, separators, percent, currency, unit; date: medium, iso, long,
    /// short), decimals is 0 to 5, a currency is a three letter code, and a default must name a live option of
    /// a status property. The formats currency and unit need the setting of the same name, given or already
    /// stored. A change to select, multi or status turns the property's text, number and date cells into
    /// options in the same write (see <see cref="OptionsFromValues"/>); row edit times stay as they were, as
    /// for the permanent delete, because the change is to the column, not to a row.
    /// </summary>
    private static async Task<IResult> EditPropertyAsync(
        string id,
        string propertyId,
        EditDatabasePropertyDto body,
        IDatabaseStore databases,
        INoteService notes,
        CancellationToken cancellationToken)
    {
        string[] settingKeys = ["format", "decimals", "currency", "unit", "hour12", "default"];
        if (CheckKeys(body.Set, body.Clear, ["name", "type", "deleted", "options", "description", .. settingKeys], ["description", .. settingKeys]) is { } keys)
            return keys;
        if (ReadText(body.Set, "name", MaxName, out var name) is { } nameRefusal)
            return nameRefusal;
        if (ReadText(body.Set, "type", MaxName, out var type) is { } typeRefusal)
            return typeRefusal;
        var trimmed = Blank(type);
        if (type is not null && trimmed is null)
            return PropertyType("A type is empty.");
        type = trimmed;
        if (type is not null && (type == PropertyTypes.Title || !PropertyTypes.IsKnown(type)))
            return PropertyType($"'{type}' is not a type a property can be changed to.");
        if (ReadFlag(body.Set, "deleted", out var deleted) is { } deletedRefusal)
            return deletedRefusal;
        if (ReadNewOptions(body.Set, out var newOptions) is { } optionsRefusal)
            return optionsRefusal;
        if (ReadText(body.Set, "description", PropertySettings.MaxDescription, out var description) is { } descriptionRefusal)
            return descriptionRefusal;
        if (description?.Any(char.IsControl) == true)
            return Invalid("A description is one line.");
        if (ReadText(body.Set, "format", MaxName, out var format) is { } formatRefusal)
            return formatRefusal;
        if (ReadDecimals(body.Set, out var decimals) is { } decimalsRefusal)
            return decimalsRefusal;
        if (ReadText(body.Set, "currency", MaxName, out var currency) is { } currencyRefusal)
            return currencyRefusal;
        if (currency is not null && !PropertySettings.IsCurrencyCode(currency))
            return Invalid("'currency' must be a code of three capital letters, such as USD.");
        if (ReadText(body.Set, "unit", MaxName, out var unit) is { } unitRefusal)
            return unitRefusal;
        if (unit is not null && !PropertySettings.IsUnit(unit))
            return Invalid($"'unit' must be 1 to {PropertySettings.MaxUnit} characters and cannot start with a digit, a sign or a decimal mark.");
        if (ReadFlag(body.Set, "hour12", out var hour12) is { } hour12Refusal)
            return hour12Refusal;
        if (ReadText(body.Set, "default", MaxName, out var defaultOption) is { } defaultRefusal)
            return defaultRefusal;
        var clear = body.Clear ?? [];
        var touchesSettings = settingKeys.Any(key => body.Set?.ContainsKey(key) == true || clear.Contains(key));

        Outcome Apply(DatabaseRecord record, IReadOnlyList<DatabaseRow>? rows, out Func<DatabaseRow, IReadOnlyDictionary<string, CellValue>?>? changeValues)
        {
            changeValues = null;
            var found = Find(record.Properties, propertyId, p => p.Id);
            if (found.Kind == FoundKind.Missing)
                return Outcome.Refused(UnknownProperty(propertyId));
            if (found.Kind == FoundKind.Raw)
                return Outcome.Refused(ReadOnlyElement(propertyId));

            var property = record.Properties[found.Index].Item!;
            if (property.Id == TitlePropertyId && (type is not null || deleted == true))
                return Outcome.Refused(Reserved());
            if (property.Id == TitlePropertyId && description is not null)
                return Outcome.Refused(Invalid("The title has no description."));
            var knownType = PropertyTypes.IsKnown(property.Type);
            if (!knownType && (type is not null || newOptions is not null || touchesSettings))
                return Outcome.Refused(ReadOnlyElement(propertyId));

            var resultType = type ?? property.Type;
            var updated = property with
            {
                Name = name ?? property.Name,
                Description = description is not null ? Blank(description) : clear.Contains("description") ? null : property.Description,
                Type = resultType,
                Deleted = deleted ?? property.Deleted,
            };
            var taken = TakenIds(record);

            if (newOptions is not null)
            {
                if (!IsOptionType(resultType))
                    return Outcome.Refused(PropertyType("Only a select, multi or status property has options."));

                var options = new List<Element<SelectOption>>(property.Config?.Options ?? []);
                if (MintOptions(newOptions, resultType, taken, options) is { } refusal)
                    return Outcome.Refused(refusal);
                updated = updated with { Config = (property.Config ?? new PropertyConfig()) with { Options = options } };
            }

            if (rows is not null && property.Type != resultType && IsOptionType(resultType))
            {
                var plan = OptionsFromValues.Make(updated, resultType, rows, MaxName, () => Mint(taken));
                updated = updated with { Config = (updated.Config ?? new PropertyConfig()) with { Options = plan.Options.ToList() } };
                changeValues = row => plan.Rewrite(row.Values);
            }

            if (touchesSettings)
            {
                var config = updated.Config ?? new PropertyConfig();
                if (format is not null)
                {
                    if (!PropertySettings.IsKnownFormat(resultType, format))
                        return Outcome.Refused(Invalid($"'{format}' is not a format a {resultType} property has."));
                    config = config with { Format = format };
                }
                else if (clear.Contains("format"))
                {
                    config = config with { Format = null };
                }

                if (((decimals is not null || currency is not null || unit is not null) && resultType != PropertyTypes.Number)
                    || (hour12 is not null && resultType != PropertyTypes.Date))
                    return Outcome.Refused(PropertyType("Decimals, currency and unit belong to a number property and hour12 to a date property."));

                config = decimals is { } places ? config with { Decimals = places } : clear.Contains("decimals") ? config with { Decimals = null } : config;
                config = currency is not null ? config with { Currency = currency } : clear.Contains("currency") ? config with { Currency = null } : config;
                config = unit is not null ? config with { Unit = unit } : clear.Contains("unit") ? config with { Unit = null } : config;
                if ((format == PropertySettings.NumberCurrency && config.Currency is null) || (format == PropertySettings.NumberUnit && config.Unit is null))
                    return Outcome.Refused(Invalid($"The format '{format}' needs '{format}' set too."));
                config = hour12 is { } twelve ? config with { Hour12 = twelve } : clear.Contains("hour12") ? config with { Hour12 = null } : config;

                if (defaultOption is not null)
                {
                    if (resultType != PropertyTypes.Status)
                        return Outcome.Refused(PropertyType("Only a status property has a default."));

                    var isLive = (config.Options ?? []).Select(e => e.Item).OfType<SelectOption>().Any(o => o.Id == defaultOption && o.Deleted != true);
                    if (!isLive)
                        return Outcome.Refused(Invalid($"'{defaultOption}' is not a live option of that property."));
                    config = config with { Default = defaultOption };
                }
                else if (clear.Contains("default"))
                {
                    config = config with { Default = null };
                }

                updated = updated with { Config = config };
            }

            var properties = new List<Element<DatabaseProperty>>(record.Properties)
            {
                [found.Index] = Element<DatabaseProperty>.Of(updated),
            };
            return Outcome.Changed(record with { Properties = properties });
        }

        // Rows are only read when the property may become an option type.
        if (type is not null && IsOptionType(type))
        {
            return await EditFromRowsAsync(id, (record, rows) =>
            {
                var outcome = Apply(record, rows, out var changeValues);
                return (outcome, changeValues);
            }, databases, notes, cancellationToken).ConfigureAwait(false);
        }

        return await EditAsync(id, record => Apply(record, null, out _), databases, notes, cancellationToken).ConfigureAwait(false);
    }

    // ---- Options -----------------------------------------------------------------------------------

    /// <summary>
    /// The property that owns the options a route names: found, readable, of a type this build knows and a
    /// type that has options. Otherwise the refusal.
    /// </summary>
    private static (int Index, DatabaseProperty? Property, IResult? Refusal) OptionOwner(DatabaseRecord record, string propertyId)
    {
        var found = Find(record.Properties, propertyId, p => p.Id);
        if (found.Kind == FoundKind.Missing)
            return (-1, null, UnknownProperty(propertyId));
        if (found.Kind == FoundKind.Raw)
            return (-1, null, ReadOnlyElement(propertyId));

        var property = record.Properties[found.Index].Item!;
        if (!PropertyTypes.IsKnown(property.Type))
            return (-1, null, ReadOnlyElement(propertyId));
        if (!IsOptionType(property.Type))
            return (-1, null, PropertyType("Only a select, multi or status property has options."));

        return (found.Index, property, null);
    }

    private static Outcome WithOptions(DatabaseRecord record, int index, DatabaseProperty property, List<Element<SelectOption>> options)
    {
        var properties = new List<Element<DatabaseProperty>>(record.Properties)
        {
            [index] = Element<DatabaseProperty>.Of(property with { Config = (property.Config ?? new PropertyConfig()) with { Options = options } }),
        };
        return Outcome.Changed(record with { Properties = properties });
    }

    private static async Task<IResult> AddOptionAsync(
        string id,
        string propertyId,
        AddDatabaseOptionDto body,
        IDatabaseStore databases,
        INoteService notes,
        CancellationToken cancellationToken)
    {
        var requested = new NewDatabaseOptionDto(body.Name, body.Color, body.Group);
        if (CheckNewOption(requested) is { } refusal)
            return refusal;

        var afterId = Blank(body.AfterOptionId);
        return await EditAsync(id, record =>
        {
            var (index, property, ownerRefusal) = OptionOwner(record, propertyId);
            if (property is null)
                return Outcome.Refused(ownerRefusal!);

            var options = new List<Element<SelectOption>>(property.Config?.Options ?? []);
            var insertAt = options.Count;
            if (afterId is not null)
            {
                var after = Find(options, afterId, o => o.Id);
                if (after.Kind == FoundKind.Missing)
                    return Outcome.Refused(UnknownOption(afterId));
                insertAt = after.Index + 1;
            }

            var minted = new List<Element<SelectOption>>();
            if (MintOptions([requested], property.Type, TakenIds(record), minted) is { } fit)
                return Outcome.Refused(fit);
            options.Insert(insertAt, minted[0]);
            return WithOptions(record, index, property, options);
        }, databases, notes, cancellationToken).ConfigureAwait(false);
    }

    /// <summary>
    /// Removes a property that is already marked deleted, and every trace of it, in one write: the
    /// property, its place in each view's visible list, widths and calcs, the filters and sorts on it, a
    /// group on it, and its cell in every row, including rows whose note the trash holds. Rows keep their
    /// edit time. A raw property, view, filter or sort is left as stored.
    /// </summary>
    private static async Task<IResult> DeletePropertyAsync(
        string id,
        string propertyId,
        IDatabaseStore databases,
        INoteService notes,
        CancellationToken cancellationToken) =>
        await EditAsync(id, record =>
        {
            if (propertyId == TitlePropertyId)
                return Outcome.Refused(Reserved());
            var found = Find(record.Properties, propertyId, p => p.Id);
            if (found.Kind == FoundKind.Missing)
                return Outcome.Refused(UnknownProperty(propertyId));
            if (found.Kind == FoundKind.Raw)
                return Outcome.Refused(ReadOnlyElement(propertyId));
            if (record.Properties[found.Index].Item!.Deleted != true)
                return Outcome.Refused(Results.Conflict(new ErrorDto("database_property_live", $"The property '{propertyId}' is not deleted. Delete it first.")));

            var properties = record.Properties.Where((_, i) => i != found.Index).ToList();
            var views = record.Views.Select(e => e.Item is { } view ? Element<DatabaseView>.Of(WithoutProperty(view, propertyId)) : e).ToList();
            return Outcome.Changed(record with { Properties = properties, Views = views });
        }, databases, notes, cancellationToken, row =>
            row.Values.ContainsKey(propertyId)
                ? row.Values.Where(pair => pair.Key != propertyId).ToDictionary(pair => pair.Key, pair => pair.Value, StringComparer.Ordinal)
                : null).ConfigureAwait(false);

    private static DatabaseView WithoutProperty(DatabaseView view, string propertyId)
    {
        var widths = view.Widths is { } w && w.ContainsKey(propertyId)
            ? w.Where(pair => pair.Key != propertyId).ToDictionary(pair => pair.Key, pair => pair.Value, StringComparer.Ordinal)
            : view.Widths;
        var calcs = view.Calcs is { } c && c.ContainsKey(propertyId)
            ? c.Where(pair => pair.Key != propertyId).ToDictionary(pair => pair.Key, pair => pair.Value, StringComparer.Ordinal)
            : view.Calcs;

        return view with
        {
            Visible = view.Visible?.Where(i => i != propertyId).ToList(),
            Widths = widths,
            Calcs = calcs,
            Filters = view.Filters?.Where(e => e.Item?.PropertyId != propertyId).ToList(),
            Sorts = view.Sorts?.Where(e => e.Item?.PropertyId != propertyId).ToList(),
            Group = view.Group?.PropertyId == propertyId ? null : view.Group,
        };
    }

    private static async Task<IResult> EditOptionAsync(
        string id,
        string propertyId,
        string optionId,
        EditDatabaseOptionDto body,
        IDatabaseStore databases,
        INoteService notes,
        CancellationToken cancellationToken)
    {
        if (CheckKeys(body.Set, body.Clear, ["name", "color", "group", "deleted"], ["color"]) is { } keys)
            return keys;
        if (ReadText(body.Set, "name", MaxName, out var name) is { } nameRefusal)
            return nameRefusal;
        if (ReadText(body.Set, "color", MaxColor, out var color) is { } colorRefusal)
            return colorRefusal;
        if (ReadText(body.Set, "group", MaxName, out var group) is { } groupRefusal)
            return groupRefusal;
        if (CheckGroupValue(group) is { } groupValue)
            return groupValue;
        if (ReadFlag(body.Set, "deleted", out var deleted) is { } deletedRefusal)
            return deletedRefusal;
        var clearColor = color is null && body.Clear?.Contains("color") == true;

        return await EditAsync(id, record =>
        {
            var (index, property, ownerRefusal) = OptionOwner(record, propertyId);
            if (property is null)
                return Outcome.Refused(ownerRefusal!);

            var options = new List<Element<SelectOption>>(property.Config?.Options ?? []);
            var found = Find(options, optionId, o => o.Id);
            if (found.Kind == FoundKind.Missing)
                return Outcome.Refused(UnknownOption(optionId));
            if (found.Kind == FoundKind.Raw)
                return Outcome.Refused(ReadOnlyElement(optionId));
            if (group is not null && property.Type != PropertyTypes.Status)
                return Outcome.Refused(Invalid("Only a status option has a group."));

            var option = options[found.Index].Item!;
            options[found.Index] = Element<SelectOption>.Of(option with
            {
                Name = name ?? option.Name,
                Color = clearColor ? null : color ?? option.Color,
                Group = group ?? option.Group,
                Deleted = deleted ?? option.Deleted,
            });
            return WithOptions(record, index, property, options);
        }, databases, notes, cancellationToken).ConfigureAwait(false);
    }

    private static async Task<IResult> MoveOptionAsync(
        string id,
        string propertyId,
        string optionId,
        MoveDatabaseOptionDto body,
        IDatabaseStore databases,
        INoteService notes,
        CancellationToken cancellationToken)
    {
        var afterId = Blank(body.AfterOptionId);
        if (afterId == optionId)
            return Invalid("An option cannot be placed after itself.");

        return await EditAsync(id, record =>
        {
            var (index, property, ownerRefusal) = OptionOwner(record, propertyId);
            if (property is null)
                return Outcome.Refused(ownerRefusal!);

            var options = new List<Element<SelectOption>>(property.Config?.Options ?? []);
            var found = Find(options, optionId, o => o.Id);
            if (found.Kind == FoundKind.Missing)
                return Outcome.Refused(UnknownOption(optionId));
            if (found.Kind == FoundKind.Raw)
                return Outcome.Refused(ReadOnlyElement(optionId));

            var moving = options[found.Index];
            options.RemoveAt(found.Index);
            var insertAt = 0;
            if (afterId is not null)
            {
                var after = Find(options, afterId, o => o.Id);
                if (after.Kind == FoundKind.Missing)
                    return Outcome.Refused(UnknownOption(afterId));
                insertAt = after.Index + 1;
            }

            options.Insert(insertAt, moving);
            return WithOptions(record, index, property, options);
        }, databases, notes, cancellationToken).ConfigureAwait(false);
    }
}
