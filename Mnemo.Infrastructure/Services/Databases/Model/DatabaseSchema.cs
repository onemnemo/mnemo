using System.Text.Json;

namespace Mnemo.Infrastructure.Services.Databases.Model;

/// <summary>
/// One element of a stored array such as a property, an option, a view, a filter or a sort. It is read as
/// <typeparamref name="T"/>. When this version cannot read it, the JSON is kept and written back in the same place.
/// </summary>
public sealed record Element<T> where T : class
{
    private Element(T? item, JsonElement? raw)
    {
        Item = item;
        Raw = raw;
    }

    /// <summary>The decoded element, or null when it could not be read.</summary>
    public T? Item { get; }

    /// <summary>The element as found, or null when it decoded.</summary>
    public JsonElement? Raw { get; }

    public bool IsRaw => Item is null;

    /// <summary>The <c>id</c> in <see cref="Raw"/>, or null when it has none or the element decoded.</summary>
    public string? RawId =>
        Raw is { ValueKind: JsonValueKind.Object } raw && raw.TryGetProperty("id", out var id) && id.ValueKind == JsonValueKind.String
            ? id.GetString()
            : null;

    public static Element<T> Of(T item) => new(item, null);

    public static Element<T> Unreadable(JsonElement raw) => new(null, raw.Clone());
}

/// <summary>A select or status option. Only <see cref="Id"/> is required.</summary>
public sealed record SelectOption(string Id)
{
    public string? Name { get; init; }

    /// <summary>A tint id. An id this version does not know is kept and shown as no tint.</summary>
    public string? Color { get; init; }

    public bool? Deleted { get; init; }

    /// <summary>For a status option: <c>todo</c>, <c>doing</c> or <c>done</c>.</summary>
    public string? Group { get; init; }

    public IReadOnlyDictionary<string, JsonElement>? Extra { get; init; }
}

public static class SelectOptionExtensions
{
    /// <summary>The options that can be read and are not deleted.</summary>
    public static List<SelectOption> Live(this IReadOnlyList<Element<SelectOption>>? options) =>
        (options ?? []).Select(element => element.Item).OfType<SelectOption>().Where(option => option.Deleted != true).ToList();
}

/// <summary>
/// The settings of a property. Every key is optional. A type change only changes the property's <c>type</c>. The keys
/// of an earlier type stay and come back with it.
/// </summary>
public sealed record PropertyConfig
{
    /// <summary>
    /// A number format or a date format depending on the property's type. The codec keeps any text. A reader treats a
    /// name outside the type's vocabulary as the default. This includes a name of the other type. See
    /// <see cref="PropertySettings.ReadFormat"/>.
    /// </summary>
    public string? Format { get; init; }

    public int? Decimals { get; init; }

    /// <summary>The ISO 4217 code a number shows with while its format is currency.</summary>
    public string? Currency { get; init; }

    /// <summary>The text a number shows after it while its format is unit, such as "km".</summary>
    public string? Unit { get; init; }

    public bool? Hour12 { get; init; }

    /// <summary>
    /// For a status property the option new rows start with. A reader falls back to the first live <c>todo</c> option
    /// when this names no live option. See <see cref="PropertySettings.StatusDefaultOptionId"/>.
    /// </summary>
    public string? Default { get; init; }

    public IReadOnlyList<Element<SelectOption>>? Options { get; init; }

    public IReadOnlyDictionary<string, JsonElement>? Extra { get; init; }
}

/// <summary>
/// A column. Only <see cref="Id"/> is required. <see cref="Type"/> may name a type that a newer version added.
/// </summary>
public sealed record DatabaseProperty(string Id)
{
    public string? Name { get; init; }

    /// <summary>One line about what the property is for, shown as a tip beside its name.</summary>
    public string? Description { get; init; }

    public string? Type { get; init; }

    public PropertyConfig? Config { get; init; }

    public bool? Deleted { get; init; }

    public IReadOnlyDictionary<string, JsonElement>? Extra { get; init; }
}

/// <summary>One filter of a view. Fields a version did not read are kept in <see cref="Extra"/>.</summary>
public sealed record ViewFilter(string Id)
{
    public string? PropertyId { get; init; }

    /// <summary>A condition name. The view engine owns the set of names, so it is kept as written.</summary>
    public string? Condition { get; init; }

    /// <summary>Any JSON value, or null when the key is absent.</summary>
    public JsonElement? Value { get; init; }

    public IReadOnlyDictionary<string, JsonElement>? Extra { get; init; }
}

/// <summary>One sort of a view with a property and a direction.</summary>
public sealed record ViewSort(string Id)
{
    public string? PropertyId { get; init; }

    /// <summary><c>asc</c> or <c>desc</c>.</summary>
    public string? Direction { get; init; }

    public IReadOnlyDictionary<string, JsonElement>? Extra { get; init; }
}

/// <summary>How a view groups its rows. Holds the property to group by and whether empty groups are hidden.</summary>
public sealed record ViewGroup(string PropertyId)
{
    public bool? HideEmpty { get; init; }

    /// <summary>The board columns not shown, by group key: <c>none</c>, <c>opt:&lt;id&gt;</c>, <c>check:true</c> or <c>check:false</c>.</summary>
    public IReadOnlyList<string>? Hidden { get; init; }

    public IReadOnlyDictionary<string, JsonElement>? Extra { get; init; }
}

/// <summary>A saved view. Only <see cref="Id"/> is required.</summary>
public sealed record DatabaseView(string Id)
{
    public string? Name { get; init; }

    /// <c>table</c>, <c>board</c> or <c>list</c>. A layout that a newer version added is kept.
    public string? Layout { get; init; }

    /// <summary>The tab position, a sort key.</summary>
    public string? Order { get; init; }

    public IReadOnlyList<Element<ViewFilter>>? Filters { get; init; }

    public IReadOnlyList<Element<ViewSort>>? Sorts { get; init; }

    public ViewGroup? Group { get; init; }

    /// <summary>Property ids in display order.</summary>
    public IReadOnlyList<string>? Visible { get; init; }

    /// <summary>Property id to width in pixels.</summary>
    public IReadOnlyDictionary<string, double>? Widths { get; init; }

    /// <summary>Property id to the id of the footer calculation shown under that column.</summary>
    public IReadOnlyDictionary<string, string>? Calcs { get; init; }

    /// <summary>Whether a row shows its page icon next to the title.</summary>
    public bool? ShowIcon { get; init; }

    /// <summary><c>peek</c> or <c>page</c>.</summary>
    public string? OpenIn { get; init; }

    public string? OwnerBlockId { get; init; }

    public IReadOnlyDictionary<string, JsonElement>? Extra { get; init; }
}
