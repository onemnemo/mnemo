using System.Text;
using System.Text.Json;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;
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
/// Adding, changing, duplicating and removing the views of a database and the filters and sorts of a
/// view. Like the schema routes, every route is one <see cref="IDatabaseStore.UpdateAsync"/> call that
/// copies the list it changes and replaces only the element it names, so a raw sibling stays as it was
/// stored. A raw view, filter or sort is refused as a target.
/// </summary>
public static partial class DatabaseSchemaEndpoints
{
    private const int MaxCondition = 32;
    private const int MaxEntries = 1000;
    private const int MaxFilterValueBytes = 4096;
    private const double MinWidth = 40;
    private const double MaxWidth = 2000;

    private static void MapDatabaseViews(this IEndpointRouteBuilder endpoints)
    {
        endpoints.MapPost("/api/databases/{id}/views", AddViewAsync)
            .RequireNotesMigrated().RequireLibraryReady();
        endpoints.MapPut("/api/databases/{id}/views/{viewId}", EditViewAsync)
            .RequireNotesMigrated().RequireLibraryReady();
        endpoints.MapDelete("/api/databases/{id}/views/{viewId}", DeleteViewAsync)
            .RequireNotesMigrated().RequireLibraryReady();
        endpoints.MapPut("/api/databases/{id}/views/{viewId}/position", MoveViewAsync)
            .RequireNotesMigrated().RequireLibraryReady();
        endpoints.MapPost("/api/databases/{id}/views/{viewId}/duplicate", DuplicateViewAsync)
            .RequireNotesMigrated().RequireLibraryReady();
        endpoints.MapPost("/api/databases/{id}/views/{viewId}/filters", AddFilterAsync)
            .RequireNotesMigrated().RequireLibraryReady();
        endpoints.MapPut("/api/databases/{id}/views/{viewId}/filters/{filterId}", EditFilterAsync)
            .RequireNotesMigrated().RequireLibraryReady();
        endpoints.MapDelete("/api/databases/{id}/views/{viewId}/filters/{filterId}", DeleteFilterAsync)
            .RequireNotesMigrated().RequireLibraryReady();
        endpoints.MapPost("/api/databases/{id}/views/{viewId}/sorts", AddSortAsync)
            .RequireNotesMigrated().RequireLibraryReady();
        endpoints.MapPut("/api/databases/{id}/views/{viewId}/sorts/{sortId}", EditSortAsync)
            .RequireNotesMigrated().RequireLibraryReady();
        endpoints.MapPut("/api/databases/{id}/views/{viewId}/sorts/{sortId}/position", MoveSortAsync)
            .RequireNotesMigrated().RequireLibraryReady();
        endpoints.MapDelete("/api/databases/{id}/views/{viewId}/sorts/{sortId}", DeleteSortAsync)
            .RequireNotesMigrated().RequireLibraryReady();
    }

    // ---- Refusals ----------------------------------------------------------------------------------

    private static IResult UnknownFilter(string id) =>
        Results.NotFound(new ErrorDto("unknown_filter", $"No filter '{id}' on that view."));

    private static IResult UnknownSort(string id) =>
        Results.NotFound(new ErrorDto("unknown_sort", $"No sort '{id}' on that view."));

    private static IResult ViewLayout(string message) =>
        Results.BadRequest(new ErrorDto("database_view_layout", message));

    private static IResult LastView() =>
        Results.Conflict(new ErrorDto("database_last_view", "A database keeps at least one view this version can show."));

    // ---- Finding and replacing ---------------------------------------------------------------------

    /// <summary>The view a route names: found and readable, or the refusal.</summary>
    private static (int Index, DatabaseView? View, IResult? Refusal) ViewTarget(DatabaseRecord record, string viewId)
    {
        var found = Find(record.Views, viewId, v => v.Id);
        if (found.Kind == FoundKind.Missing)
            return (-1, null, UnknownView(viewId));
        if (found.Kind == FoundKind.Raw)
            return (-1, null, ReadOnlyElement(viewId));

        return (found.Index, record.Views[found.Index].Item!, null);
    }

    private static Outcome WithView(DatabaseRecord record, int index, DatabaseView view)
    {
        var views = new List<Element<DatabaseView>>(record.Views)
        {
            [index] = Element<DatabaseView>.Of(view),
        };
        return Outcome.Changed(record with { Views = views });
    }

    /// <summary>A copy of a view's filters or sorts and the place of one decoded element in it, or the refusal.</summary>
    private static (List<Element<T>> List, int Index, IResult? Refusal) Child<T>(
        IReadOnlyList<Element<T>>? source,
        string id,
        Func<T, string> idOf,
        Func<string, IResult> unknown) where T : class
    {
        var list = new List<Element<T>>(source ?? []);
        var found = Find(list, id, idOf);
        if (found.Kind == FoundKind.Missing)
            return (list, -1, unknown(id));
        if (found.Kind == FoundKind.Raw)
            return (list, -1, ReadOnlyElement(id));

        return (list, found.Index, null);
    }

    /// <summary>
    /// A filter, sort or group may use a property that exists and is neither raw nor deleted. The Name
    /// property is always allowed.
    /// </summary>
    private static IResult? CheckPropertyRef(DatabaseRecord record, string propertyId)
    {
        var found = Find(record.Properties, propertyId, p => p.Id);
        if (found.Kind == FoundKind.Raw)
            return ReadOnlyElement(propertyId);
        if (found.Kind == FoundKind.Missing)
            return propertyId == TitlePropertyId ? null : UnknownProperty(propertyId);

        return record.Properties[found.Index].Item!.Deleted == true
            ? Invalid($"The property '{propertyId}' is deleted.")
            : null;
    }

    // ---- Reading a body ----------------------------------------------------------------------------

    private static IResult? ReadPropertyId(string? value, out string? propertyId)
    {
        propertyId = Blank(value);
        if (propertyId is null)
            return Invalid("A property id is needed.");
        return propertyId.Length > MaxName ? Invalid($"A property id is longer than {MaxName} characters.") : null;
    }

    private static IResult? CheckCondition(string? condition) =>
        string.IsNullOrEmpty(condition) ? Invalid("A condition is needed.")
        : condition.Length > MaxCondition ? Invalid($"A condition is longer than {MaxCondition} characters.")
        : null;

    private static IResult? CheckFilterValue(JsonElement value, string key)
    {
        if (value.ValueKind is JsonValueKind.Null or JsonValueKind.Undefined)
            return Invalid($"'{key}' is null. Use clear to remove a value.");
        return Encoding.UTF8.GetByteCount(value.GetRawText()) > MaxFilterValueBytes
            ? Invalid($"'{key}' is larger than {MaxFilterValueBytes} bytes.")
            : null;
    }

    private static IResult? CheckDirection(string? direction) =>
        direction is "asc" or "desc" ? null : Invalid("A direction is asc or desc.");

    private static IResult? ReadVisible(Dictionary<string, JsonElement>? set, out List<string>? visible)
    {
        visible = null;
        if (set is null || !set.TryGetValue("visible", out var element))
            return null;
        if (element.ValueKind != JsonValueKind.Array)
            return Invalid("'visible' must be a list.");

        if (element.GetArrayLength() > MaxEntries)
            return Invalid($"'visible' holds more than {MaxEntries} entries.");

        var read = new List<string>();
        var seen = new HashSet<string>(StringComparer.Ordinal);
        foreach (var entry in element.EnumerateArray())
        {
            if (entry.ValueKind != JsonValueKind.String)
                return Invalid("'visible' holds property ids as text.");
            var propertyId = entry.GetString()!;
            if (propertyId.Length == 0 || propertyId.Length > MaxName)
                return Invalid($"A property id in 'visible' is empty or longer than {MaxName} characters.");
            if (!seen.Add(propertyId))
                return Invalid($"'visible' lists '{propertyId}' twice.");
            read.Add(propertyId);
        }

        visible = read;
        return null;
    }

    private static IResult? ReadWidths(Dictionary<string, JsonElement>? set, out Dictionary<string, double>? widths)
    {
        widths = null;
        if (set is null || !set.TryGetValue("widths", out var element))
            return null;
        if (element.ValueKind != JsonValueKind.Object)
            return Invalid("'widths' must be an object.");

        var read = new Dictionary<string, double>(StringComparer.Ordinal);
        foreach (var entry in element.EnumerateObject())
        {
            if (read.Count >= MaxEntries)
                return Invalid($"'widths' holds more than {MaxEntries} entries.");
            if (entry.Name.Length == 0 || entry.Name.Length > MaxName)
                return Invalid($"A property id in 'widths' is empty or longer than {MaxName} characters.");
            if (entry.Value.ValueKind != JsonValueKind.Number
                || !entry.Value.TryGetDouble(out var width)
                || !double.IsFinite(width)
                || width < MinWidth
                || width > MaxWidth)
            {
                return Invalid($"The width of '{entry.Name}' must be a number from {MinWidth} to {MaxWidth}.");
            }

            read[entry.Name] = width;
        }

        widths = read;
        return null;
    }

    private static IResult? ReadCalcs(Dictionary<string, JsonElement>? set, out Dictionary<string, string>? calcs)
    {
        calcs = null;
        if (set is null || !set.TryGetValue("calcs", out var element))
            return null;
        if (element.ValueKind != JsonValueKind.Object)
            return Invalid("'calcs' must be an object.");

        var read = new Dictionary<string, string>(StringComparer.Ordinal);
        foreach (var entry in element.EnumerateObject())
        {
            if (read.Count >= MaxEntries)
                return Invalid($"'calcs' holds more than {MaxEntries} entries.");
            if (entry.Name.Length == 0 || entry.Name.Length > MaxName)
                return Invalid($"A property id in 'calcs' is empty or longer than {MaxName} characters.");
            if (entry.Value.ValueKind != JsonValueKind.String
                || entry.Value.GetString() is not { Length: > 0 } calc
                || calc.Length > MaxName)
            {
                return Invalid($"The calculation of '{entry.Name}' must be text of 1 to {MaxName} characters.");
            }

            read[entry.Name] = calc;
        }

        calcs = read;
        return null;
    }

    private static IResult? ReadGroup(Dictionary<string, JsonElement>? set, out ViewGroup? group)
    {
        group = null;
        if (set is null || !set.TryGetValue("group", out var element))
            return null;
        if (element.ValueKind != JsonValueKind.Object)
            return Invalid("'group' must be an object.");

        string? propertyId = null;
        bool? hideEmpty = null;
        List<string>? hidden = null;
        foreach (var field in element.EnumerateObject())
        {
            switch (field.Name)
            {
                case "propertyId":
                    if (field.Value.ValueKind != JsonValueKind.String)
                        return Invalid("A group's 'propertyId' must be text.");
                    propertyId = Blank(field.Value.GetString());
                    break;
                case "hideEmpty":
                    if (field.Value.ValueKind is not (JsonValueKind.True or JsonValueKind.False))
                        return Invalid("A group's 'hideEmpty' must be true or false.");
                    hideEmpty = field.Value.GetBoolean();
                    break;
                case "hidden":
                    if (ReadGroupKeys(field.Value, out hidden) is { } hiddenRefusal)
                        return hiddenRefusal;
                    break;
                default:
                    return Invalid($"A group has no '{field.Name}'.");
            }
        }

        if (propertyId is null)
            return Invalid("A group needs a propertyId.");

        group = new ViewGroup(propertyId) { HideEmpty = hideEmpty, Hidden = hidden };
        return null;
    }

    /// <summary>The group keys of hidden board columns: distinct, non-empty text.</summary>
    private static IResult? ReadGroupKeys(JsonElement element, out List<string>? keys)
    {
        keys = null;
        if (element.ValueKind != JsonValueKind.Array)
            return Invalid("A group's 'hidden' must be a list.");
        if (element.GetArrayLength() > MaxEntries)
            return Invalid($"A group's 'hidden' holds more than {MaxEntries} entries.");

        var read = new List<string>();
        var seen = new HashSet<string>(StringComparer.Ordinal);
        foreach (var entry in element.EnumerateArray())
        {
            if (entry.ValueKind != JsonValueKind.String)
                return Invalid("A group's 'hidden' holds group keys as text.");
            var key = entry.GetString()!;
            if (key.Length == 0 || key.Length > MaxName)
                return Invalid($"A group key in 'hidden' is empty or longer than {MaxName} characters.");
            if (!seen.Add(key))
                return Invalid("A group's 'hidden' names a group twice.");
            read.Add(key);
        }

        keys = read;
        return null;
    }

    // ---- Views -------------------------------------------------------------------------------------

    /// <summary>The highest order among decoded views whose order is a valid sort key, or null when none has one.</summary>
    private static string? HighestOrder(IReadOnlyList<Element<DatabaseView>> views)
    {
        string? highest = null;
        foreach (var element in views)
        {
            if (element.Item?.Order is { } order
                && SortKeys.IsValid(order)
                && (highest is null || string.CompareOrdinal(order, highest) > 0))
            {
                highest = order;
            }
        }

        return highest;
    }

    /// <summary>
    /// The views with one of them right after another, or first when <paramref name="afterId"/> is null. Only
    /// sort keys change, and only the moved view's when its neighbours leave room for a key between them. A
    /// view this version cannot read keeps its key.
    /// </summary>
    private static List<Element<DatabaseView>> Placed(IReadOnlyList<Element<DatabaseView>> views, string viewId, string? afterId)
    {
        var placed = new List<Element<DatabaseView>>(views);
        // The order the tabs show: by key, with a missing one first, then by place in the list.
        var order = Enumerable.Range(0, views.Count)
            .Where(i => views[i].Item is not null)
            .DistinctBy(i => views[i].Item!.Id)
            .OrderBy(i => views[i].Item!.Order ?? string.Empty, StringComparer.Ordinal)
            .ToList();

        var from = order.FindIndex(i => views[i].Item!.Id == viewId);
        var moving = order[from];
        order.RemoveAt(from);
        var at = afterId is null ? 0 : order.FindIndex(i => views[i].Item!.Id == afterId) + 1;
        order.Insert(at, moving);

        var before = at == 0 ? null : views[order[at - 1]].Item!.Order;
        var after = at == order.Count - 1 ? null : views[order[at + 1]].Item!.Order;
        var fits = (at == 0 || SortKeys.IsValid(before))
            && (at == order.Count - 1 || SortKeys.IsValid(after))
            && (before is null || after is null || string.CompareOrdinal(before, after) < 0);
        if (fits)
        {
            Give(moving, SortKeys.Between(before, after));
            return placed;
        }

        string? last = null;
        foreach (var index in order)
            Give(index, last = SortKeys.Between(last, null));
        return placed;

        void Give(int index, string key) => placed[index] = Element<DatabaseView>.Of(placed[index].Item! with { Order = key });
    }

    private static async Task<IResult> MoveViewAsync(
        string id,
        string viewId,
        MoveDatabaseViewDto body,
        IDatabaseStore databases,
        INoteService notes,
        CancellationToken cancellationToken)
    {
        var afterId = Blank(body.AfterViewId);
        if (afterId == viewId)
            return Invalid("A view cannot be placed after itself.");

        return await EditAsync(id, record =>
        {
            if (ViewTarget(record, viewId).Refusal is { } refusal)
                return Outcome.Refused(refusal);
            if (afterId is not null && ViewTarget(record, afterId).Refusal is { } afterRefusal)
                return Outcome.Refused(afterRefusal);

            return Outcome.Changed(record with { Views = Placed(record.Views, viewId, afterId) });
        }, databases, notes, cancellationToken).ConfigureAwait(false);
    }

    private static async Task<IResult> AddViewAsync(
        string id,
        AddDatabaseViewDto body,
        IDatabaseStore databases,
        INoteService notes,
        CancellationToken cancellationToken)
    {
        if (CheckName(body.Name, "A view") is { } nameRefusal)
            return nameRefusal;
        var layout = body.Layout;
        if (!Layouts.IsKnown(layout))
            return ViewLayout("A layout is table, board or list.");
        var name = body.Name!;
        var orderFrom = Blank(body.OrderFromViewId);

        return await EditAsync(id, record =>
        {
            if (orderFrom is not null && ViewTarget(record, orderFrom).Refusal is { } orderRefusal)
                return Outcome.Refused(orderRefusal);

            var view = new DatabaseView(Mint(TakenIds(record)))
            {
                Name = name,
                Layout = layout,
                Order = SortKeys.Between(HighestOrder(record.Views), null),
                Filters = [],
                Sorts = [],
                Widths = new Dictionary<string, double>(),
                OpenIn = OpenModes.Peek,
            };
            return Outcome.Changed(record with { Views = [.. record.Views, Element<DatabaseView>.Of(view)] }) with
            {
                Order = orderFrom is null ? null : new ViewOrderCopy(orderFrom, view.Id),
            };
        }, databases, notes, cancellationToken).ConfigureAwait(false);
    }

    private static async Task<IResult> EditViewAsync(
        string id,
        string viewId,
        EditDatabaseViewDto body,
        IDatabaseStore databases,
        INoteService notes,
        CancellationToken cancellationToken)
    {
        if (CheckKeys(body.Set, body.Clear, ["name", "layout", "openIn", "visible", "widths", "calcs", "showIcon", "group"], ["visible", "widths", "calcs", "showIcon", "group", "sorts", "filters"]) is { } keys)
            return keys;
        if (ReadText(body.Set, "name", MaxName, out var name) is { } nameRefusal)
            return nameRefusal;
        if (ReadText(body.Set, "layout", MaxName, out var layout) is { } layoutRefusal)
            return layoutRefusal;
        if (layout is not null && !Layouts.IsKnown(layout))
            return ViewLayout("A layout is table, board or list.");
        if (ReadText(body.Set, "openIn", MaxName, out var openIn) is { } openInRefusal)
            return openInRefusal;
        if (openIn is not (null or OpenModes.Peek or OpenModes.Page))
            return Invalid("A row opens in peek or page.");
        if (ReadVisible(body.Set, out var visible) is { } visibleRefusal)
            return visibleRefusal;
        if (ReadWidths(body.Set, out var widths) is { } widthsRefusal)
            return widthsRefusal;
        if (ReadCalcs(body.Set, out var calcs) is { } calcsRefusal)
            return calcsRefusal;
        if (ReadFlag(body.Set, "showIcon", out var showIcon) is { } showIconRefusal)
            return showIconRefusal;
        if (ReadGroup(body.Set, out var group) is { } groupRefusal)
            return groupRefusal;

        var clear = body.Clear ?? [];
        var clearVisible = visible is null && clear.Contains("visible");
        var clearWidths = clear.Contains("widths");
        var clearCalcs = clear.Contains("calcs");
        var clearShowIcon = showIcon is null && clear.Contains("showIcon");
        var clearGroup = group is null && clear.Contains("group");
        var clearSorts = clear.Contains("sorts");
        var clearFilters = clear.Contains("filters");

        return await EditAsync(id, record =>
        {
            var (index, view, refusal) = ViewTarget(record, viewId);
            if (view is null)
                return Outcome.Refused(refusal!);
            if (layout is not null && !Layouts.IsKnown(view.Layout))
                return Outcome.Refused(ReadOnlyElement(viewId));
            if (group is not null && CheckPropertyRef(record, group.PropertyId) is { } groupProperty)
                return Outcome.Refused(groupProperty);

            var merged = view.Widths;
            if (clearWidths || widths is not null)
            {
                var map = new Dictionary<string, double>(StringComparer.Ordinal);
                if (!clearWidths)
                {
                    foreach (var (key, width) in view.Widths ?? new Dictionary<string, double>())
                        map[key] = width;
                }

                if (widths is not null)
                {
                    foreach (var (key, width) in widths)
                        map[key] = width;
                }

                merged = map;
            }

            var mergedCalcs = view.Calcs;
            if (calcs is not null || (clearCalcs && view.Calcs is not null))
            {
                var map = new Dictionary<string, string>(StringComparer.Ordinal);
                if (!clearCalcs)
                {
                    foreach (var (key, calc) in view.Calcs ?? new Dictionary<string, string>())
                        map[key] = calc;
                }

                if (calcs is not null)
                {
                    foreach (var (key, calc) in calcs)
                        map[key] = calc;
                }

                mergedCalcs = map;
            }

            return WithView(record, index, view with
            {
                Name = name ?? view.Name,
                Layout = layout ?? view.Layout,
                OpenIn = openIn ?? view.OpenIn,
                Visible = clearVisible ? null : visible ?? view.Visible,
                Widths = merged,
                Calcs = mergedCalcs,
                ShowIcon = clearShowIcon ? null : showIcon ?? view.ShowIcon,
                Filters = clearFilters && view.Filters is not null ? [] : view.Filters,
                Sorts = clearSorts && view.Sorts is not null ? [] : view.Sorts,
                Group = clearGroup ? null : group ?? view.Group,
            });
        }, databases, notes, cancellationToken).ConfigureAwait(false);
    }

    private static async Task<IResult> DeleteViewAsync(
        string id,
        string viewId,
        IDatabaseStore databases,
        INoteService notes,
        CancellationToken cancellationToken) =>
        await EditAsync(id, record =>
        {
            var (index, _, refusal) = ViewTarget(record, viewId);
            if (refusal is not null)
                return Outcome.Refused(refusal);

            var remaining = record.Views.Where((_, i) => i != index).ToList();
            if (!remaining.Any(v => v.Item is { } item && Layouts.IsKnown(item.Layout)))
                return Outcome.Refused(LastView());

            return Outcome.Changed(record with { Views = remaining });
        }, databases, notes, cancellationToken).ConfigureAwait(false);

    private static async Task<IResult> DuplicateViewAsync(
        string id,
        string viewId,
        IDatabaseStore databases,
        INoteService notes,
        CancellationToken cancellationToken) =>
        await EditAsync(id, record =>
        {
            var (_, source, refusal) = ViewTarget(record, viewId);
            if (source is null)
                return Outcome.Refused(refusal!);

            var taken = TakenIds(record);
            var copyId = Mint(taken);
            var filters = (source.Filters ?? []).Select(e => Reissue(e, f => f with { Id = Mint(taken) }, taken)).ToList();
            var sorts = (source.Sorts ?? []).Select(e => Reissue(e, s => s with { Id = Mint(taken) }, taken)).ToList();

            var copy = source with
            {
                Id = copyId,
                Filters = filters,
                Sorts = sorts,
                OwnerBlockId = null,
            };
            var views = Placed([.. record.Views, Element<DatabaseView>.Of(copy)], copyId, viewId);
            return Outcome.Changed(record with { Views = views }) with { Order = new ViewOrderCopy(viewId, copyId) };
        }, databases, notes, cancellationToken).ConfigureAwait(false);

    /// <summary>
    /// A copy of a filter or sort under a new id. A raw one is copied key for key with only its <c>id</c>
    /// replaced, and one that carries no text id is copied as it is.
    /// </summary>
    private static Element<T> Reissue<T>(Element<T> element, Func<T, T> withNewId, HashSet<string> taken) where T : class
    {
        if (element.Item is { } item)
            return Element<T>.Of(withNewId(item));

        var raw = element.Raw!.Value;
        if (raw.ValueKind != JsonValueKind.Object
            || !raw.TryGetProperty("id", out var oldId)
            || oldId.ValueKind != JsonValueKind.String)
        {
            return element;
        }

        var newId = Mint(taken);
        using var stream = new MemoryStream();
        using (var writer = new Utf8JsonWriter(stream))
        {
            writer.WriteStartObject();
            foreach (var field in raw.EnumerateObject())
            {
                if (field.NameEquals("id"))
                {
                    writer.WriteString("id", newId);
                    continue;
                }

                writer.WritePropertyName(field.Name);
                field.Value.WriteTo(writer);
            }

            writer.WriteEndObject();
        }

        using var document = JsonDocument.Parse(stream.ToArray());
        return Element<T>.Unreadable(document.RootElement);
    }

    // ---- Filters -----------------------------------------------------------------------------------

    private static async Task<IResult> AddFilterAsync(
        string id,
        string viewId,
        AddViewFilterDto body,
        IDatabaseStore databases,
        INoteService notes,
        CancellationToken cancellationToken)
    {
        if (ReadPropertyId(body.PropertyId, out var propertyId) is { } propertyRefusal)
            return propertyRefusal;
        if (CheckCondition(body.Condition) is { } conditionRefusal)
            return conditionRefusal;
        JsonElement? value = null;
        if (body.Value.ValueKind != JsonValueKind.Undefined)
        {
            if (CheckFilterValue(body.Value, "value") is { } valueRefusal)
                return valueRefusal;
            value = body.Value;
        }

        return await EditAsync(id, record =>
        {
            var (index, view, refusal) = ViewTarget(record, viewId);
            if (view is null)
                return Outcome.Refused(refusal!);
            if (CheckPropertyRef(record, propertyId!) is { } property)
                return Outcome.Refused(property);

            var filter = new ViewFilter(Mint(TakenIds(record)))
            {
                PropertyId = propertyId,
                Condition = body.Condition,
                Value = value,
            };
            return WithView(record, index, view with { Filters = [.. view.Filters ?? [], Element<ViewFilter>.Of(filter)] });
        }, databases, notes, cancellationToken).ConfigureAwait(false);
    }

    private static async Task<IResult> EditFilterAsync(
        string id,
        string viewId,
        string filterId,
        EditViewFilterDto body,
        IDatabaseStore databases,
        INoteService notes,
        CancellationToken cancellationToken)
    {
        if (CheckKeys(body.Set, body.Clear, ["propertyId", "condition", "value"], ["value"]) is { } keys)
            return keys;
        if (ReadText(body.Set, "propertyId", MaxName, out var propertyText) is { } propertyTextRefusal)
            return propertyTextRefusal;
        string? propertyId = null;
        if (propertyText is not null && ReadPropertyId(propertyText, out propertyId) is { } propertyRefusal)
            return propertyRefusal;
        if (ReadText(body.Set, "condition", MaxName, out var condition) is { } conditionTextRefusal)
            return conditionTextRefusal;
        if (condition is not null && CheckCondition(condition) is { } conditionRefusal)
            return conditionRefusal;
        JsonElement? value = null;
        if (body.Set is not null && body.Set.TryGetValue("value", out var element))
        {
            if (CheckFilterValue(element, "value") is { } valueRefusal)
                return valueRefusal;
            value = element;
        }

        var clearValue = value is null && body.Clear?.Contains("value") == true;

        return await EditAsync(id, record =>
        {
            var (index, view, refusal) = ViewTarget(record, viewId);
            if (view is null)
                return Outcome.Refused(refusal!);
            var (filters, at, childRefusal) = Child(view.Filters, filterId, f => f.Id, UnknownFilter);
            if (childRefusal is not null)
                return Outcome.Refused(childRefusal);
            if (propertyId is not null && CheckPropertyRef(record, propertyId) is { } property)
                return Outcome.Refused(property);

            var filter = filters[at].Item!;
            filters[at] = Element<ViewFilter>.Of(filter with
            {
                PropertyId = propertyId ?? filter.PropertyId,
                Condition = condition ?? filter.Condition,
                Value = clearValue ? null : value ?? filter.Value,
            });
            return WithView(record, index, view with { Filters = filters });
        }, databases, notes, cancellationToken).ConfigureAwait(false);
    }

    private static async Task<IResult> DeleteFilterAsync(
        string id,
        string viewId,
        string filterId,
        IDatabaseStore databases,
        INoteService notes,
        CancellationToken cancellationToken) =>
        await EditAsync(id, record =>
        {
            var (index, view, refusal) = ViewTarget(record, viewId);
            if (view is null)
                return Outcome.Refused(refusal!);
            var (filters, at, childRefusal) = Child(view.Filters, filterId, f => f.Id, UnknownFilter);
            if (childRefusal is not null)
                return Outcome.Refused(childRefusal);

            filters.RemoveAt(at);
            return WithView(record, index, view with { Filters = filters });
        }, databases, notes, cancellationToken).ConfigureAwait(false);

    // ---- Sorts -------------------------------------------------------------------------------------

    private static async Task<IResult> AddSortAsync(
        string id,
        string viewId,
        AddViewSortDto body,
        IDatabaseStore databases,
        INoteService notes,
        CancellationToken cancellationToken)
    {
        if (ReadPropertyId(body.PropertyId, out var propertyId) is { } propertyRefusal)
            return propertyRefusal;
        if (CheckDirection(body.Direction) is { } directionRefusal)
            return directionRefusal;

        return await EditAsync(id, record =>
        {
            var (index, view, refusal) = ViewTarget(record, viewId);
            if (view is null)
                return Outcome.Refused(refusal!);
            if (CheckPropertyRef(record, propertyId!) is { } property)
                return Outcome.Refused(property);

            var sort = new ViewSort(Mint(TakenIds(record)))
            {
                PropertyId = propertyId,
                Direction = body.Direction,
            };
            return WithView(record, index, view with { Sorts = [.. view.Sorts ?? [], Element<ViewSort>.Of(sort)] });
        }, databases, notes, cancellationToken).ConfigureAwait(false);
    }

    private static async Task<IResult> EditSortAsync(
        string id,
        string viewId,
        string sortId,
        EditViewSortDto body,
        IDatabaseStore databases,
        INoteService notes,
        CancellationToken cancellationToken)
    {
        if (CheckKeys(body.Set, body.Clear, ["propertyId", "direction"], []) is { } keys)
            return keys;
        if (ReadText(body.Set, "propertyId", MaxName, out var propertyText) is { } propertyTextRefusal)
            return propertyTextRefusal;
        string? propertyId = null;
        if (propertyText is not null && ReadPropertyId(propertyText, out propertyId) is { } propertyRefusal)
            return propertyRefusal;
        if (ReadText(body.Set, "direction", MaxName, out var direction) is { } directionTextRefusal)
            return directionTextRefusal;
        if (direction is not null && CheckDirection(direction) is { } directionRefusal)
            return directionRefusal;

        return await EditAsync(id, record =>
        {
            var (index, view, refusal) = ViewTarget(record, viewId);
            if (view is null)
                return Outcome.Refused(refusal!);
            var (sorts, at, childRefusal) = Child(view.Sorts, sortId, s => s.Id, UnknownSort);
            if (childRefusal is not null)
                return Outcome.Refused(childRefusal);
            if (propertyId is not null && CheckPropertyRef(record, propertyId) is { } property)
                return Outcome.Refused(property);

            var sort = sorts[at].Item!;
            sorts[at] = Element<ViewSort>.Of(sort with
            {
                PropertyId = propertyId ?? sort.PropertyId,
                Direction = direction ?? sort.Direction,
            });
            return WithView(record, index, view with { Sorts = sorts });
        }, databases, notes, cancellationToken).ConfigureAwait(false);
    }

    private static async Task<IResult> MoveSortAsync(
        string id,
        string viewId,
        string sortId,
        MoveViewSortDto body,
        IDatabaseStore databases,
        INoteService notes,
        CancellationToken cancellationToken)
    {
        var afterId = Blank(body.AfterSortId);
        if (afterId == sortId)
            return Invalid("A sort cannot be placed after itself.");

        return await EditAsync(id, record =>
        {
            var (index, view, refusal) = ViewTarget(record, viewId);
            if (view is null)
                return Outcome.Refused(refusal!);
            var (sorts, at, childRefusal) = Child(view.Sorts, sortId, s => s.Id, UnknownSort);
            if (childRefusal is not null)
                return Outcome.Refused(childRefusal);

            var moving = sorts[at];
            sorts.RemoveAt(at);
            var insertAt = 0;
            if (afterId is not null)
            {
                var after = Find(sorts, afterId, s => s.Id);
                if (after.Kind == FoundKind.Missing)
                    return Outcome.Refused(UnknownSort(afterId));
                insertAt = after.Index + 1;
            }

            sorts.Insert(insertAt, moving);
            return WithView(record, index, view with { Sorts = sorts });
        }, databases, notes, cancellationToken).ConfigureAwait(false);
    }

    private static async Task<IResult> DeleteSortAsync(
        string id,
        string viewId,
        string sortId,
        IDatabaseStore databases,
        INoteService notes,
        CancellationToken cancellationToken) =>
        await EditAsync(id, record =>
        {
            var (index, view, refusal) = ViewTarget(record, viewId);
            if (view is null)
                return Outcome.Refused(refusal!);
            var (sorts, at, childRefusal) = Child(view.Sorts, sortId, s => s.Id, UnknownSort);
            if (childRefusal is not null)
                return Outcome.Refused(childRefusal);

            sorts.RemoveAt(at);
            return WithView(record, index, view with { Sorts = sorts });
        }, databases, notes, cancellationToken).ConfigureAwait(false);
}
