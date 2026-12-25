using System.Text;
using System.Text.Json;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;
using Mnemo.Core.Identity;
using Mnemo.Core.Services;
using Mnemo.Host.Contracts.Databases;
using Mnemo.Infrastructure.Services.Databases.Model;
using Mnemo.Infrastructure.Services.Databases.Persistence;
using static Mnemo.Host.Contracts.Input;
using static Mnemo.Host.Databases.DatabaseRefusals;
using static Mnemo.Infrastructure.Services.Databases.Model.DatabaseNames;

namespace Mnemo.Host.Databases;

/// <summary>
/// The routes for the views of a database and the filters and sorts of a view. They work like the property routes.
/// </summary>
public static partial class DatabaseSchemaEndpoints
{
    private const int MaxCondition = 32;
    private const int MaxEntries = 1000;
    private const int MaxFilterValueBytes = 4096;
    private const int MaxFilterValueDepth = 8;
    private const double MinWidth = 40;
    private const double MaxWidth = 2000;

    private static void MapDatabaseViews(this IEndpointRouteBuilder endpoints)
    {
        endpoints.MapPost("/api/databases/{id}/views", AddViewAsync);
        endpoints.MapPut("/api/databases/{id}/views/{viewId}", EditViewAsync);
        endpoints.MapDelete("/api/databases/{id}/views/{viewId}", DeleteViewAsync);
        endpoints.MapPut("/api/databases/{id}/views/{viewId}/position", MoveViewAsync);
        endpoints.MapPost("/api/databases/{id}/views/{viewId}/duplicate", DuplicateViewAsync);
        endpoints.MapPost("/api/databases/{id}/views/{viewId}/filters", AddFilterAsync);
        endpoints.MapPut("/api/databases/{id}/views/{viewId}/filters/{filterId}", EditFilterAsync);
        endpoints.MapDelete("/api/databases/{id}/views/{viewId}/filters/{filterId}", DeleteFilterAsync);
        endpoints.MapPost("/api/databases/{id}/views/{viewId}/sorts", AddSortAsync);
        endpoints.MapPut("/api/databases/{id}/views/{viewId}/sorts/{sortId}", EditSortAsync);
        endpoints.MapPut("/api/databases/{id}/views/{viewId}/sorts/{sortId}/position", MoveSortAsync);
        endpoints.MapDelete("/api/databases/{id}/views/{viewId}/sorts/{sortId}", DeleteSortAsync);
    }

    /// <summary>The view a route names. Returns the refusal when it is missing or cannot be read.</summary>
    private static (int Index, DatabaseView? View, IResult? Refusal) ViewTarget(DatabaseRecord record, string viewId)
    {
        var (views, index, refusal) = Child(record.Views, viewId, v => v.Id, UnknownView);
        return refusal is null ? (index, views[index].Item, null) : (-1, null, refusal);
    }

    /// <summary>Like <see cref="EditAsync"/>, for a change to one view. The callback returns the changed view or a refusal.</summary>
    private static Task<IResult> EditOneViewAsync(
        string id,
        string viewId,
        Func<DatabaseRecord, DatabaseView, (DatabaseView? View, IResult? Refusal)> change,
        IDatabaseStore databases,
        INoteService notes,
        CancellationToken cancellationToken) =>
        EditAsync(id, record =>
        {
            var (index, view, refusal) = ViewTarget(record, viewId);
            if (view is null)
                return Outcome.Refuse(refusal!);

            var (changed, changeRefusal) = change(record, view);
            if (changed is null)
                return Outcome.Refuse(changeRefusal!);

            var views = new List<Element<DatabaseView>>(record.Views) { [index] = Element<DatabaseView>.Of(changed) };
            return Outcome.Changed(record with { Views = views });
        }, databases, notes, cancellationToken);

    /// <summary>The filters or the sorts of a view with what the routes need to edit one of them.</summary>
    private sealed record ViewList<T>(
        Func<DatabaseView, IReadOnlyList<Element<T>>?> Of,
        Func<DatabaseView, IReadOnlyList<Element<T>>, DatabaseView> Put,
        Func<T, string> IdOf,
        Func<string, IResult> Unknown) where T : class;

    private static readonly ViewList<ViewFilter> Filters =
        new(view => view.Filters, (view, filters) => view with { Filters = filters }, filter => filter.Id, UnknownFilter);

    private static readonly ViewList<ViewSort> Sorts =
        new(view => view.Sorts, (view, sorts) => view with { Sorts = sorts }, sort => sort.Id, UnknownSort);

    /// <summary>
    /// Like <see cref="EditOneViewAsync"/> for one filter or sort. The callback edits the copied list in place or
    /// returns a refusal.
    /// </summary>
    private static Task<IResult> EditListAsync<T>(
        string id,
        string viewId,
        string itemId,
        ViewList<T> list,
        Func<DatabaseRecord, List<Element<T>>, int, IResult?> change,
        IDatabaseStore databases,
        INoteService notes,
        CancellationToken cancellationToken) where T : class =>
        EditOneViewAsync(id, viewId, (record, view) =>
        {
            var (items, index, refusal) = Child(list.Of(view), itemId, list.IdOf, list.Unknown);
            refusal ??= change(record, items, index);
            return refusal is null ? (list.Put(view, items), null) : (null, refusal);
        }, databases, notes, cancellationToken);

    /// <summary>
    /// A filter, sort or group may use a property that this version can read and that is not deleted. The Name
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

    private static IResult? ReadPropertyId(string? value, out string? propertyId)
    {
        propertyId = Blank(value);
        if (propertyId is null)
            return Invalid("A property id is needed.");
        return propertyId.Length > DatabaseLimits.Name ? Invalid($"A property id is longer than {DatabaseLimits.Name} characters.") : null;
    }

    private static IResult? CheckCondition(string? condition) =>
        string.IsNullOrEmpty(condition) ? Invalid("A condition is needed.")
        : condition.Length > MaxCondition ? Invalid($"A condition is longer than {MaxCondition} characters.")
        : null;

    private static IResult? CheckFilterValue(JsonElement value, string key)
    {
        if (value.ValueKind is JsonValueKind.Null or JsonValueKind.Undefined)
            return Invalid($"'{key}' is null. Use clear to remove a value.");
        if (IsDeeperThan(value, MaxFilterValueDepth))
            return Invalid($"'{key}' is nested more than {MaxFilterValueDepth} levels deep.");
        return Encoding.UTF8.GetByteCount(value.GetRawText()) > MaxFilterValueBytes
            ? Invalid($"'{key}' is larger than {MaxFilterValueBytes} bytes.")
            : null;
    }

    private static bool IsDeeperThan(JsonElement value, int levels) => value.ValueKind switch
    {
        JsonValueKind.Array => levels == 0 || value.EnumerateArray().Any(item => IsDeeperThan(item, levels - 1)),
        JsonValueKind.Object => levels == 0 || value.EnumerateObject().Any(field => IsDeeperThan(field.Value, levels - 1)),
        _ => false,
    };

    private static IResult? CheckDirection(string? direction) =>
        direction is "asc" or "desc" ? null : Invalid("A direction is asc or desc.");

    private static IResult? ReadVisible(Dictionary<string, JsonElement>? set, out List<string>? visible)
    {
        visible = null;
        return set is not null && set.TryGetValue("visible", out var element)
            ? ReadKeys(element, "'visible'", "property id", out visible)
            : null;
    }

    /// <summary>Reads a list of distinct, non-empty texts.</summary>
    private static IResult? ReadKeys(JsonElement element, string label, string what, out List<string>? keys)
    {
        keys = null;
        if (element.ValueKind != JsonValueKind.Array)
            return Invalid($"{label} must be a list.");
        if (element.GetArrayLength() > MaxEntries)
            return Invalid($"{label} holds more than {MaxEntries} entries.");

        var read = new List<string>();
        var seen = new HashSet<string>(StringComparer.Ordinal);
        foreach (var entry in element.EnumerateArray())
        {
            if (entry.ValueKind != JsonValueKind.String)
                return Invalid($"{label} holds each {what} as text.");
            var key = entry.GetString()!;
            if (key.Length is 0 or > DatabaseLimits.Name)
                return Invalid($"{label} has a {what} that is empty or longer than {DatabaseLimits.Name} characters.");
            if (!seen.Add(key))
                return Invalid($"{label} names a {what} twice.");
            read.Add(key);
        }

        keys = read;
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
            if (entry.Name.Length == 0 || entry.Name.Length > DatabaseLimits.Name)
                return Invalid($"A property id in 'widths' is empty or longer than {DatabaseLimits.Name} characters.");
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
            if (entry.Name.Length == 0 || entry.Name.Length > DatabaseLimits.Name)
                return Invalid($"A property id in 'calcs' is empty or longer than {DatabaseLimits.Name} characters.");
            if (entry.Value.ValueKind != JsonValueKind.String
                || entry.Value.GetString() is not { Length: > 0 } calc
                || calc.Length > DatabaseLimits.Name)
            {
                return Invalid($"The calculation of '{entry.Name}' must be text of 1 to {DatabaseLimits.Name} characters.");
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
                    if (ReadKeys(field.Value, "A group's 'hidden'", "group key", out hidden) is { } hiddenRefusal)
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
    /// The views with one of them moved right after another, or first when <paramref name="afterId"/> is null. Only
    /// sort keys change. Only the moved view's key changes when its neighbours leave room between them. A view this
    /// version cannot read keeps its key.
    /// </summary>
    private static List<Element<DatabaseView>> Placed(IReadOnlyList<Element<DatabaseView>> views, string viewId, string? afterId)
    {
        var placed = new List<Element<DatabaseView>>(views);
        // The order the tabs show. Sorted by key with a missing key first and then by place in the list.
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
                return Outcome.Refuse(refusal);
            if (afterId is not null && ViewTarget(record, afterId).Refusal is { } afterRefusal)
                return Outcome.Refuse(afterRefusal);

            return Outcome.Changed(record with { Views = Placed(record.Views, viewId, afterId) });
        }, databases, notes, cancellationToken).ConfigureAwait(false);
    }

    private static async Task<IResult> AddViewAsync(
        string id,
        AddDatabaseViewDto body,
        IDatabaseStore databases,
        INoteService notes,
        SidGenerator sids,
        CancellationToken cancellationToken)
    {
        if (CheckName(body.Name, "A view") is { } nameRefusal)
            return nameRefusal;
        var layout = body.Layout;
        if (!Layouts.IsKnown(layout))
            return ViewLayout();
        var name = body.Name!;
        var orderFrom = Blank(body.OrderFromViewId);

        return await EditAsync(id, record =>
        {
            if (orderFrom is not null && ViewTarget(record, orderFrom).Refusal is { } orderRefusal)
                return Outcome.Refuse(orderRefusal);

            var view = new DatabaseView(new ItemIds(sids, record).Next())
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
        if (ReadText(body.Set, "name", DatabaseLimits.Name, out var name) is { } nameRefusal)
            return nameRefusal;
        if (ReadText(body.Set, "layout", DatabaseLimits.Name, out var layout) is { } layoutRefusal)
            return layoutRefusal;
        if (layout is not null && !Layouts.IsKnown(layout))
            return ViewLayout();
        if (ReadText(body.Set, "openIn", DatabaseLimits.Name, out var openIn) is { } openInRefusal)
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

        return await EditOneViewAsync(id, viewId, (record, view) =>
        {
            if (layout is not null && !Layouts.IsKnown(view.Layout))
                return (null, ReadOnlyElement(viewId));
            if (group is not null && CheckPropertyRef(record, group.PropertyId) is { } groupProperty)
                return (null, groupProperty);

            return (view with
            {
                Name = name ?? view.Name,
                Layout = layout ?? view.Layout,
                OpenIn = openIn ?? view.OpenIn,
                Visible = clearVisible ? null : visible ?? view.Visible,
                // Clearing widths that were never stored writes an empty object. Clearing calculations writes nothing.
                Widths = widths is null && !clearWidths ? view.Widths : Merged(clearWidths ? null : view.Widths, widths),
                Calcs = calcs is null && (!clearCalcs || view.Calcs is null) ? view.Calcs : Merged(clearCalcs ? null : view.Calcs, calcs),
                ShowIcon = clearShowIcon ? null : showIcon ?? view.ShowIcon,
                Filters = clearFilters && view.Filters is not null ? [] : view.Filters,
                Sorts = clearSorts && view.Sorts is not null ? [] : view.Sorts,
                Group = clearGroup ? null : group ?? view.Group,
            }, null);
        }, databases, notes, cancellationToken).ConfigureAwait(false);
    }

    private static Dictionary<string, TValue> Merged<TValue>(IReadOnlyDictionary<string, TValue>? stored, Dictionary<string, TValue>? given)
    {
        var merged = new Dictionary<string, TValue>(StringComparer.Ordinal);
        foreach (var (key, value) in (stored ?? new Dictionary<string, TValue>()).Concat(given ?? []))
            merged[key] = value;
        return merged;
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
                return Outcome.Refuse(refusal);

            var remaining = record.Views.Where((_, i) => i != index).ToList();
            if (!HasViewToShow(remaining))
                return Outcome.Refuse(LastView());

            return Outcome.Changed(record with { Views = remaining });
        }, databases, notes, cancellationToken).ConfigureAwait(false);

    /// <summary>Whether this version can show one of the views. A database keeps at least one.</summary>
    internal static bool HasViewToShow(IEnumerable<Element<DatabaseView>> views) =>
        views.Any(view => view.Item is { } item && Layouts.IsKnown(item.Layout));

    private static async Task<IResult> DuplicateViewAsync(
        string id,
        string viewId,
        IDatabaseStore databases,
        INoteService notes,
        SidGenerator sids,
        CancellationToken cancellationToken) =>
        await EditAsync(id, record =>
        {
            var (_, source, refusal) = ViewTarget(record, viewId);
            if (source is null)
                return Outcome.Refuse(refusal!);

            var ids = new ItemIds(sids, record);
            var copyId = ids.Next();
            var filters = (source.Filters ?? []).Select(e => Reissue(e, (f, id) => f with { Id = id }, ids)).ToList();
            var sorts = (source.Sorts ?? []).Select(e => Reissue(e, (s, id) => s with { Id = id }, ids)).ToList();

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
    /// A copy of a filter or sort under a new id. One that cannot be read is copied key for key. Only its <c>id</c>
    /// is replaced when it has one.
    /// </summary>
    private static Element<T> Reissue<T>(Element<T> element, Func<T, string, T> withId, ItemIds ids) where T : class
    {
        if (element.Item is { } item)
            return Element<T>.Of(withId(item, ids.Next()));

        if (element.RawId is null)
            return element;

        var newId = ids.Next();
        using var stream = new MemoryStream();
        using (var writer = new Utf8JsonWriter(stream))
        {
            writer.WriteStartObject();
            foreach (var field in element.Raw!.Value.EnumerateObject())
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

    private static async Task<IResult> AddFilterAsync(
        string id,
        string viewId,
        AddViewFilterDto body,
        IDatabaseStore databases,
        INoteService notes,
        SidGenerator sids,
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

        return await EditOneViewAsync(id, viewId, (record, view) =>
        {
            if (CheckPropertyRef(record, propertyId!) is { } property)
                return (null, property);

            var filter = new ViewFilter(new ItemIds(sids, record).Next())
            {
                PropertyId = propertyId,
                Condition = body.Condition,
                Value = value,
            };
            return (view with { Filters = [.. view.Filters ?? [], Element<ViewFilter>.Of(filter)] }, null);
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
        if (ReadText(body.Set, "propertyId", DatabaseLimits.Name, out var propertyText) is { } propertyTextRefusal)
            return propertyTextRefusal;
        string? propertyId = null;
        if (propertyText is not null && ReadPropertyId(propertyText, out propertyId) is { } propertyRefusal)
            return propertyRefusal;
        if (ReadText(body.Set, "condition", DatabaseLimits.Name, out var condition) is { } conditionTextRefusal)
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

        return await EditListAsync(id, viewId, filterId, Filters, (record, filters, at) =>
        {
            if (propertyId is not null && CheckPropertyRef(record, propertyId) is { } property)
                return property;

            var filter = filters[at].Item!;
            filters[at] = Element<ViewFilter>.Of(filter with
            {
                PropertyId = propertyId ?? filter.PropertyId,
                Condition = condition ?? filter.Condition,
                Value = clearValue ? null : value ?? filter.Value,
            });
            return null;
        }, databases, notes, cancellationToken).ConfigureAwait(false);
    }

    private static async Task<IResult> DeleteFilterAsync(
        string id,
        string viewId,
        string filterId,
        IDatabaseStore databases,
        INoteService notes,
        CancellationToken cancellationToken) =>
        await EditListAsync(id, viewId, filterId, Filters, (_, filters, at) =>
        {
            filters.RemoveAt(at);
            return null;
        }, databases, notes, cancellationToken).ConfigureAwait(false);

    private static async Task<IResult> AddSortAsync(
        string id,
        string viewId,
        AddViewSortDto body,
        IDatabaseStore databases,
        INoteService notes,
        SidGenerator sids,
        CancellationToken cancellationToken)
    {
        if (ReadPropertyId(body.PropertyId, out var propertyId) is { } propertyRefusal)
            return propertyRefusal;
        if (CheckDirection(body.Direction) is { } directionRefusal)
            return directionRefusal;

        return await EditOneViewAsync(id, viewId, (record, view) =>
        {
            if (CheckPropertyRef(record, propertyId!) is { } property)
                return (null, property);

            var sort = new ViewSort(new ItemIds(sids, record).Next())
            {
                PropertyId = propertyId,
                Direction = body.Direction,
            };
            return (view with { Sorts = [.. view.Sorts ?? [], Element<ViewSort>.Of(sort)] }, null);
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
        if (ReadText(body.Set, "propertyId", DatabaseLimits.Name, out var propertyText) is { } propertyTextRefusal)
            return propertyTextRefusal;
        string? propertyId = null;
        if (propertyText is not null && ReadPropertyId(propertyText, out propertyId) is { } propertyRefusal)
            return propertyRefusal;
        if (ReadText(body.Set, "direction", DatabaseLimits.Name, out var direction) is { } directionTextRefusal)
            return directionTextRefusal;
        if (direction is not null && CheckDirection(direction) is { } directionRefusal)
            return directionRefusal;

        return await EditListAsync(id, viewId, sortId, Sorts, (record, sorts, at) =>
        {
            if (propertyId is not null && CheckPropertyRef(record, propertyId) is { } property)
                return property;

            var sort = sorts[at].Item!;
            sorts[at] = Element<ViewSort>.Of(sort with
            {
                PropertyId = propertyId ?? sort.PropertyId,
                Direction = direction ?? sort.Direction,
            });
            return null;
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

        return await EditListAsync(id, viewId, sortId, Sorts, (_, sorts, at) => MoveAfter(sorts, at, afterId, s => s.Id, UnknownSort), databases, notes, cancellationToken)
            .ConfigureAwait(false);
    }

    private static async Task<IResult> DeleteSortAsync(
        string id,
        string viewId,
        string sortId,
        IDatabaseStore databases,
        INoteService notes,
        CancellationToken cancellationToken) =>
        await EditListAsync(id, viewId, sortId, Sorts, (_, sorts, at) =>
        {
            sorts.RemoveAt(at);
            return null;
        }, databases, notes, cancellationToken).ConfigureAwait(false);
}
