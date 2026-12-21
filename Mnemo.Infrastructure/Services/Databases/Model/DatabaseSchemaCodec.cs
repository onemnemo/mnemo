using System.Collections.ObjectModel;
using System.Text.Json;

namespace Mnemo.Infrastructure.Services.Databases.Model;

/// <summary>
/// Reads and writes the <c>PropertiesJson</c> and <c>ViewsJson</c> arrays. Each element decodes on
/// its own: one that breaks a rule is kept as raw JSON in its place and never makes the rest
/// unreadable. Keys this build does not know are kept and written back.
/// </summary>
public static class DatabaseSchemaCodec
{
    private delegate bool TryDecode<T>(JsonElement element, out T value) where T : class;

    // ---- Arrays ----------------------------------------------------------------------------------

    /// <summary>
    /// Reads a properties array. Null or empty text is no properties. Throws <see cref="JsonException"/>
    /// when the text is not a JSON array.
    /// </summary>
    public static IReadOnlyList<Element<DatabaseProperty>> DecodeProperties(string? json) =>
        DecodeArray<DatabaseProperty>(json, TryDecodeProperty);

    /// <summary>
    /// The compact JSON array of the properties. An element that was unreadable is written back exactly
    /// as it was found.
    /// </summary>
    public static string EncodeProperties(IReadOnlyList<Element<DatabaseProperty>> properties) =>
        EncodeArray<DatabaseProperty>(properties, WriteProperty);

    /// <summary>
    /// Reads a views array. Null or empty text is no views. Throws <see cref="JsonException"/> when the
    /// text is not a JSON array.
    /// </summary>
    public static IReadOnlyList<Element<DatabaseView>> DecodeViews(string? json) =>
        DecodeArray<DatabaseView>(json, TryDecodeView);

    /// <summary>
    /// The compact JSON array of the views. Every view is written with <c>group</c> and
    /// <c>ownerBlockId</c>, as <c>null</c> when unset, so these two keys are always present. An element
    /// that was unreadable is written back exactly as it was found.
    /// </summary>
    public static string EncodeViews(IReadOnlyList<Element<DatabaseView>> views) =>
        EncodeArray<DatabaseView>(views, WriteView);

    /// <summary>The unknown top-level fields of a record, from its <c>ExtraJson</c>. Null when there are none.</summary>
    public static IReadOnlyDictionary<string, JsonElement>? DecodeExtra(string? json)
    {
        if (string.IsNullOrWhiteSpace(json))
            return null;

        var root = DatabaseJson.Parse(json);
        if (root.ValueKind != JsonValueKind.Object)
            throw new JsonException("Extra fields are not a JSON object.");

        var extra = new Dictionary<string, JsonElement>(StringComparer.Ordinal);
        foreach (var property in root.EnumerateObject())
            extra[property.Name] = property.Value.Clone();
        return DatabaseJson.FreezeExtra(extra);
    }

    /// <summary>The <c>ExtraJson</c> text for a record, or null when there are no unknown fields.</summary>
    public static string? EncodeExtra(IReadOnlyDictionary<string, JsonElement>? extra)
    {
        if (extra is not { Count: > 0 })
            return null;

        return DatabaseJson.Write(writer =>
        {
            writer.WriteStartObject();
            foreach (var key in extra.Keys.Order(StringComparer.Ordinal))
            {
                writer.WritePropertyName(key);
                extra[key].WriteTo(writer);
            }

            writer.WriteEndObject();
        });
    }

    /// <summary>
    /// Every id a database already uses: its properties, their options, its views, their filters and
    /// sorts. A new id is minted against this set so it cannot repeat one. A raw element contributes
    /// the <c>id</c> it carries, if any.
    /// </summary>
    public static HashSet<string> CollectIds(
        IReadOnlyList<Element<DatabaseProperty>> properties,
        IReadOnlyList<Element<DatabaseView>> views)
    {
        var ids = new HashSet<string>(StringComparer.Ordinal);

        foreach (var property in properties)
        {
            if (property.Item is not { } p)
            {
                AddRawId(ids, property.Raw);
                continue;
            }

            ids.Add(p.Id);
            foreach (var option in p.Config?.Options ?? [])
            {
                if (option.Item is { } o)
                    ids.Add(o.Id);
                else
                    AddRawId(ids, option.Raw);
            }
        }

        foreach (var view in views)
        {
            if (view.Item is not { } v)
            {
                AddRawId(ids, view.Raw);
                continue;
            }

            ids.Add(v.Id);
            foreach (var filter in v.Filters ?? [])
            {
                if (filter.Item is { } f)
                    ids.Add(f.Id);
                else
                    AddRawId(ids, filter.Raw);
            }

            foreach (var sort in v.Sorts ?? [])
            {
                if (sort.Item is { } s)
                    ids.Add(s.Id);
                else
                    AddRawId(ids, sort.Raw);
            }
        }

        return ids;
    }

    private static void AddRawId(HashSet<string> ids, JsonElement? raw)
    {
        if (raw is { ValueKind: JsonValueKind.Object } element
            && element.TryGetProperty("id", out var id)
            && id.ValueKind == JsonValueKind.String)
        {
            ids.Add(id.GetString()!);
        }
    }

    private static IReadOnlyList<Element<T>> DecodeArray<T>(string? json, TryDecode<T> decode) where T : class
    {
        if (string.IsNullOrWhiteSpace(json))
            return ReadOnlyCollection<Element<T>>.Empty;

        var root = DatabaseJson.Parse(json);
        if (root.ValueKind != JsonValueKind.Array)
            throw new JsonException("Expected a JSON array.");

        return DecodeElements(root, decode);
    }

    private static IReadOnlyList<Element<T>> DecodeElements<T>(JsonElement array, TryDecode<T> decode) where T : class
    {
        var list = new List<Element<T>>(array.GetArrayLength());
        foreach (var element in array.EnumerateArray())
            list.Add(decode(element, out var item) ? Element<T>.Of(item) : Element<T>.Unreadable(element));
        return list.AsReadOnly();
    }

    private static string EncodeArray<T>(IReadOnlyList<Element<T>> elements, Action<Utf8JsonWriter, T> write) where T : class =>
        DatabaseJson.Write(writer =>
        {
            writer.WriteStartArray();
            WriteElements(writer, elements, write);
            writer.WriteEndArray();
        });

    private static void WriteElements<T>(Utf8JsonWriter writer, IReadOnlyList<Element<T>> elements, Action<Utf8JsonWriter, T> write) where T : class
    {
        foreach (var element in elements)
        {
            if (element.Item is { } item)
                write(writer, item);
            else
                element.Raw!.Value.WriteTo(writer);
        }
    }

    // ---- Shared readers --------------------------------------------------------------------------

    private static bool TryId(JsonElement value, out string id) =>
        DatabaseJson.TryString(value, out id) && id.Length > 0;

    private static bool TryStringList(JsonElement value, out IReadOnlyList<string> list)
    {
        list = [];
        if (value.ValueKind != JsonValueKind.Array)
            return false;

        var items = new List<string>(value.GetArrayLength());
        foreach (var item in value.EnumerateArray())
        {
            if (!DatabaseJson.TryString(item, out var s))
                return false;
            items.Add(s);
        }

        list = items.AsReadOnly();
        return true;
    }

    private static void WriteStringList(Utf8JsonWriter writer, string name, IReadOnlyList<string> list)
    {
        writer.WriteStartArray(name);
        foreach (var item in list)
            writer.WriteStringValue(item);
        writer.WriteEndArray();
    }

    // ---- Options ---------------------------------------------------------------------------------

    private static bool TryDecodeOption(JsonElement element, out SelectOption option)
    {
        option = null!;
        if (element.ValueKind != JsonValueKind.Object)
            return false;

        string? id = null;
        string? name = null;
        string? color = null;
        string? group = null;
        bool? deleted = null;
        Dictionary<string, JsonElement>? extra = null;
        foreach (var property in element.EnumerateObject())
        {
            switch (property.Name)
            {
                case "id":
                    if (!TryId(property.Value, out var i))
                        return false;
                    id = i;
                    break;
                case "name":
                    if (!DatabaseJson.TryString(property.Value, out var n))
                        return false;
                    name = n;
                    break;
                case "color":
                    if (!DatabaseJson.TryString(property.Value, out var c))
                        return false;
                    color = c;
                    break;
                case "group":
                    if (!DatabaseJson.TryString(property.Value, out var g))
                        return false;
                    group = g;
                    break;
                case "deleted":
                    if (!DatabaseJson.TryBool(property.Value, out var d))
                        return false;
                    deleted = d;
                    break;
                default:
                    (extra ??= new(StringComparer.Ordinal))[property.Name] = property.Value.Clone();
                    break;
            }
        }

        if (id is null)
            return false;

        option = new SelectOption(id)
        {
            Name = name,
            Color = color,
            Group = group,
            Deleted = deleted,
            Extra = DatabaseJson.FreezeExtra(extra),
        };
        return true;
    }

    private static void WriteOption(Utf8JsonWriter writer, SelectOption option)
    {
        writer.WriteStartObject();
        writer.WriteString("id", option.Id);
        if (option.Name is not null)
            writer.WriteString("name", option.Name);
        if (option.Color is not null)
            writer.WriteString("color", option.Color);
        if (option.Group is not null)
            writer.WriteString("group", option.Group);
        if (option.Deleted is { } deleted)
            writer.WriteBoolean("deleted", deleted);
        DatabaseJson.WriteExtra(writer, option.Extra);
        writer.WriteEndObject();
    }

    // ---- Properties ------------------------------------------------------------------------------

    private static bool TryDecodeConfig(JsonElement element, out PropertyConfig config)
    {
        config = null!;
        if (element.ValueKind != JsonValueKind.Object)
            return false;

        string? format = null;
        string? defaultOption = null;
        int? decimals = null;
        string? currency = null;
        string? unit = null;
        bool? hour12 = null;
        IReadOnlyList<Element<SelectOption>>? options = null;
        Dictionary<string, JsonElement>? extra = null;
        foreach (var property in element.EnumerateObject())
        {
            switch (property.Name)
            {
                case "format":
                    if (!DatabaseJson.TryString(property.Value, out var f))
                        return false;
                    format = f;
                    break;
                case "default":
                    if (!DatabaseJson.TryString(property.Value, out var d))
                        return false;
                    defaultOption = d;
                    break;
                case "decimals":
                    if (!DatabaseJson.TryInt(property.Value, out var places))
                        return false;
                    decimals = places;
                    break;
                case "currency":
                    if (!DatabaseJson.TryString(property.Value, out var c))
                        return false;
                    currency = c;
                    break;
                case "unit":
                    if (!DatabaseJson.TryString(property.Value, out var u))
                        return false;
                    unit = u;
                    break;
                case "hour12":
                    if (!DatabaseJson.TryBool(property.Value, out var h))
                        return false;
                    hour12 = h;
                    break;
                case "options":
                    if (property.Value.ValueKind != JsonValueKind.Array)
                        return false;
                    options = DecodeElements<SelectOption>(property.Value, TryDecodeOption);
                    break;
                default:
                    (extra ??= new(StringComparer.Ordinal))[property.Name] = property.Value.Clone();
                    break;
            }
        }

        config = new PropertyConfig
        {
            Format = format,
            Default = defaultOption,
            Decimals = decimals,
            Currency = currency,
            Unit = unit,
            Hour12 = hour12,
            Options = options,
            Extra = DatabaseJson.FreezeExtra(extra),
        };
        return true;
    }

    private static void WriteConfig(Utf8JsonWriter writer, PropertyConfig config)
    {
        writer.WriteStartObject();
        if (config.Format is not null)
            writer.WriteString("format", config.Format);
        if (config.Decimals is { } decimals)
            writer.WriteNumber("decimals", decimals);
        if (config.Currency is not null)
            writer.WriteString("currency", config.Currency);
        if (config.Unit is not null)
            writer.WriteString("unit", config.Unit);
        if (config.Hour12 is { } hour12)
            writer.WriteBoolean("hour12", hour12);
        if (config.Default is not null)
            writer.WriteString("default", config.Default);
        if (config.Options is { } options)
        {
            writer.WriteStartArray("options");
            WriteElements<SelectOption>(writer, options, WriteOption);
            writer.WriteEndArray();
        }

        DatabaseJson.WriteExtra(writer, config.Extra);
        writer.WriteEndObject();
    }

    private static bool TryDecodeProperty(JsonElement element, out DatabaseProperty property)
    {
        property = null!;
        if (element.ValueKind != JsonValueKind.Object)
            return false;

        string? id = null;
        string? name = null;
        string? description = null;
        string? type = null;
        PropertyConfig? config = null;
        bool? deleted = null;
        Dictionary<string, JsonElement>? extra = null;
        foreach (var entry in element.EnumerateObject())
        {
            switch (entry.Name)
            {
                case "id":
                    if (!TryId(entry.Value, out var i))
                        return false;
                    id = i;
                    break;
                case "name":
                    if (!DatabaseJson.TryString(entry.Value, out var n))
                        return false;
                    name = n;
                    break;
                case "type":
                    if (!DatabaseJson.TryString(entry.Value, out var t))
                        return false;
                    type = t;
                    break;
                case "description":
                    if (!DatabaseJson.TryString(entry.Value, out var about))
                        return false;
                    description = about;
                    break;
                case "config":
                    if (!TryDecodeConfig(entry.Value, out var cfg))
                        return false;
                    config = cfg;
                    break;
                case "deleted":
                    if (!DatabaseJson.TryBool(entry.Value, out var d))
                        return false;
                    deleted = d;
                    break;
                default:
                    (extra ??= new(StringComparer.Ordinal))[entry.Name] = entry.Value.Clone();
                    break;
            }
        }

        if (id is null)
            return false;

        property = new DatabaseProperty(id)
        {
            Name = name,
            Description = description,
            Type = type,
            Config = config,
            Deleted = deleted,
            Extra = DatabaseJson.FreezeExtra(extra),
        };
        return true;
    }

    private static void WriteProperty(Utf8JsonWriter writer, DatabaseProperty property)
    {
        writer.WriteStartObject();
        writer.WriteString("id", property.Id);
        if (property.Name is not null)
            writer.WriteString("name", property.Name);
        if (property.Description is not null)
            writer.WriteString("description", property.Description);
        if (property.Type is not null)
            writer.WriteString("type", property.Type);
        if (property.Config is { } config)
        {
            writer.WritePropertyName("config");
            WriteConfig(writer, config);
        }

        if (property.Deleted is { } deleted)
            writer.WriteBoolean("deleted", deleted);
        DatabaseJson.WriteExtra(writer, property.Extra);
        writer.WriteEndObject();
    }

    // ---- Filters and sorts -----------------------------------------------------------------------

    private static bool TryDecodeFilter(JsonElement element, out ViewFilter filter)
    {
        filter = null!;
        if (element.ValueKind != JsonValueKind.Object)
            return false;

        string? id = null;
        string? propertyId = null;
        string? condition = null;
        JsonElement? value = null;
        Dictionary<string, JsonElement>? extra = null;
        foreach (var entry in element.EnumerateObject())
        {
            switch (entry.Name)
            {
                case "id":
                    if (!TryId(entry.Value, out var i))
                        return false;
                    id = i;
                    break;
                case "propertyId":
                    if (!DatabaseJson.TryString(entry.Value, out var p))
                        return false;
                    propertyId = p;
                    break;
                case "condition":
                    if (!DatabaseJson.TryString(entry.Value, out var c))
                        return false;
                    condition = c;
                    break;
                case "value":
                    value = entry.Value.Clone();
                    break;
                default:
                    (extra ??= new(StringComparer.Ordinal))[entry.Name] = entry.Value.Clone();
                    break;
            }
        }

        if (id is null)
            return false;

        filter = new ViewFilter(id)
        {
            PropertyId = propertyId,
            Condition = condition,
            Value = value,
            Extra = DatabaseJson.FreezeExtra(extra),
        };
        return true;
    }

    private static void WriteFilter(Utf8JsonWriter writer, ViewFilter filter)
    {
        writer.WriteStartObject();
        writer.WriteString("id", filter.Id);
        if (filter.PropertyId is not null)
            writer.WriteString("propertyId", filter.PropertyId);
        if (filter.Condition is not null)
            writer.WriteString("condition", filter.Condition);
        if (filter.Value is { } value)
        {
            writer.WritePropertyName("value");
            value.WriteTo(writer);
        }

        DatabaseJson.WriteExtra(writer, filter.Extra);
        writer.WriteEndObject();
    }

    private static bool TryDecodeSort(JsonElement element, out ViewSort sort)
    {
        sort = null!;
        if (element.ValueKind != JsonValueKind.Object)
            return false;

        string? id = null;
        string? propertyId = null;
        string? direction = null;
        Dictionary<string, JsonElement>? extra = null;
        foreach (var entry in element.EnumerateObject())
        {
            switch (entry.Name)
            {
                case "id":
                    if (!TryId(entry.Value, out var i))
                        return false;
                    id = i;
                    break;
                case "propertyId":
                    if (!DatabaseJson.TryString(entry.Value, out var p))
                        return false;
                    propertyId = p;
                    break;
                case "direction":
                    if (!DatabaseJson.TryString(entry.Value, out var d))
                        return false;
                    direction = d;
                    break;
                default:
                    (extra ??= new(StringComparer.Ordinal))[entry.Name] = entry.Value.Clone();
                    break;
            }
        }

        if (id is null)
            return false;

        sort = new ViewSort(id)
        {
            PropertyId = propertyId,
            Direction = direction,
            Extra = DatabaseJson.FreezeExtra(extra),
        };
        return true;
    }

    private static void WriteSort(Utf8JsonWriter writer, ViewSort sort)
    {
        writer.WriteStartObject();
        writer.WriteString("id", sort.Id);
        if (sort.PropertyId is not null)
            writer.WriteString("propertyId", sort.PropertyId);
        if (sort.Direction is not null)
            writer.WriteString("direction", sort.Direction);
        DatabaseJson.WriteExtra(writer, sort.Extra);
        writer.WriteEndObject();
    }

    // ---- Views -----------------------------------------------------------------------------------

    private static bool TryDecodeGroup(JsonElement element, out ViewGroup? group)
    {
        group = null;
        if (element.ValueKind == JsonValueKind.Null)
            return true;
        if (element.ValueKind != JsonValueKind.Object)
            return false;

        string? propertyId = null;
        bool? hideEmpty = null;
        IReadOnlyList<string>? hidden = null;
        Dictionary<string, JsonElement>? extra = null;
        foreach (var entry in element.EnumerateObject())
        {
            switch (entry.Name)
            {
                case "propertyId":
                    if (!DatabaseJson.TryString(entry.Value, out var p))
                        return false;
                    propertyId = p;
                    break;
                case "hideEmpty":
                    if (!DatabaseJson.TryBool(entry.Value, out var h))
                        return false;
                    hideEmpty = h;
                    break;
                case "hidden":
                    if (!TryStringList(entry.Value, out var keys))
                        return false;
                    hidden = keys;
                    break;
                default:
                    (extra ??= new(StringComparer.Ordinal))[entry.Name] = entry.Value.Clone();
                    break;
            }
        }

        if (propertyId is null)
            return false;

        group = new ViewGroup(propertyId) { HideEmpty = hideEmpty, Hidden = hidden, Extra = DatabaseJson.FreezeExtra(extra) };
        return true;
    }

    private static bool TryDecodeWidths(JsonElement element, out IReadOnlyDictionary<string, double> widths)
    {
        widths = ReadOnlyDictionary<string, double>.Empty;
        if (element.ValueKind != JsonValueKind.Object)
            return false;

        var map = new Dictionary<string, double>(StringComparer.Ordinal);
        foreach (var entry in element.EnumerateObject())
        {
            if (!DatabaseJson.TryFinite(entry.Value, out var width))
                return false;
            map[entry.Name] = width;
        }

        widths = new ReadOnlyDictionary<string, double>(map);
        return true;
    }

    private static bool TryDecodeCalcs(JsonElement element, out IReadOnlyDictionary<string, string> calcs)
    {
        calcs = ReadOnlyDictionary<string, string>.Empty;
        if (element.ValueKind != JsonValueKind.Object)
            return false;

        var map = new Dictionary<string, string>(StringComparer.Ordinal);
        foreach (var entry in element.EnumerateObject())
        {
            if (!DatabaseJson.TryString(entry.Value, out var calc))
                return false;
            map[entry.Name] = calc;
        }

        calcs = new ReadOnlyDictionary<string, string>(map);
        return true;
    }

    private static bool TryDecodeView(JsonElement element, out DatabaseView view)
    {
        view = null!;
        if (element.ValueKind != JsonValueKind.Object)
            return false;

        string? id = null;
        string? name = null;
        string? layout = null;
        string? order = null;
        string? openIn = null;
        string? ownerBlockId = null;
        IReadOnlyList<Element<ViewFilter>>? filters = null;
        IReadOnlyList<Element<ViewSort>>? sorts = null;
        ViewGroup? group = null;
        IReadOnlyList<string>? visible = null;
        IReadOnlyDictionary<string, double>? widths = null;
        IReadOnlyDictionary<string, string>? calcs = null;
        bool? showIcon = null;
        Dictionary<string, JsonElement>? extra = null;
        foreach (var entry in element.EnumerateObject())
        {
            switch (entry.Name)
            {
                case "id":
                    if (!TryId(entry.Value, out var i))
                        return false;
                    id = i;
                    break;
                case "name":
                    if (!DatabaseJson.TryString(entry.Value, out var n))
                        return false;
                    name = n;
                    break;
                case "layout":
                    if (!DatabaseJson.TryString(entry.Value, out var l))
                        return false;
                    layout = l;
                    break;
                case "order":
                    if (!DatabaseJson.TryString(entry.Value, out var o))
                        return false;
                    order = o;
                    break;
                case "openIn":
                    if (!DatabaseJson.TryString(entry.Value, out var open))
                        return false;
                    openIn = open;
                    break;
                case "ownerBlockId":
                    if (entry.Value.ValueKind != JsonValueKind.Null)
                    {
                        if (!DatabaseJson.TryString(entry.Value, out var owner))
                            return false;
                        ownerBlockId = owner;
                    }

                    break;
                case "filters":
                    if (entry.Value.ValueKind != JsonValueKind.Array)
                        return false;
                    filters = DecodeElements<ViewFilter>(entry.Value, TryDecodeFilter);
                    break;
                case "sorts":
                    if (entry.Value.ValueKind != JsonValueKind.Array)
                        return false;
                    sorts = DecodeElements<ViewSort>(entry.Value, TryDecodeSort);
                    break;
                case "group":
                    if (!TryDecodeGroup(entry.Value, out group))
                        return false;
                    break;
                case "visible":
                    if (!TryStringList(entry.Value, out var shown))
                        return false;
                    visible = shown;
                    break;
                case "widths":
                    if (!TryDecodeWidths(entry.Value, out var w))
                        return false;
                    widths = w;
                    break;
                case "calcs":
                    if (!TryDecodeCalcs(entry.Value, out var c))
                        return false;
                    calcs = c;
                    break;
                case "showIcon":
                    if (!DatabaseJson.TryBool(entry.Value, out var icon))
                        return false;
                    showIcon = icon;
                    break;
                default:
                    (extra ??= new(StringComparer.Ordinal))[entry.Name] = entry.Value.Clone();
                    break;
            }
        }

        if (id is null)
            return false;

        view = new DatabaseView(id)
        {
            Name = name,
            Layout = layout,
            Order = order,
            Filters = filters,
            Sorts = sorts,
            Group = group,
            Visible = visible,
            Widths = widths,
            Calcs = calcs,
            ShowIcon = showIcon,
            OpenIn = openIn,
            OwnerBlockId = ownerBlockId,
            Extra = DatabaseJson.FreezeExtra(extra),
        };
        return true;
    }

    /// <summary>Writes one view. The keys <c>group</c> and <c>ownerBlockId</c> are always written, as <c>null</c> when unset.</summary>
    private static void WriteView(Utf8JsonWriter writer, DatabaseView view)
    {
        writer.WriteStartObject();
        writer.WriteString("id", view.Id);
        if (view.Name is not null)
            writer.WriteString("name", view.Name);
        if (view.Layout is not null)
            writer.WriteString("layout", view.Layout);
        if (view.Order is not null)
            writer.WriteString("order", view.Order);
        if (view.Filters is { } filters)
        {
            writer.WriteStartArray("filters");
            WriteElements<ViewFilter>(writer, filters, WriteFilter);
            writer.WriteEndArray();
        }

        if (view.Sorts is { } sorts)
        {
            writer.WriteStartArray("sorts");
            WriteElements<ViewSort>(writer, sorts, WriteSort);
            writer.WriteEndArray();
        }

        // Written even when null: a view this build makes always carries both keys.
        if (view.Group is { } group)
        {
            writer.WriteStartObject("group");
            writer.WriteString("propertyId", group.PropertyId);
            if (group.HideEmpty is { } hideEmpty)
                writer.WriteBoolean("hideEmpty", hideEmpty);
            if (group.Hidden is { } hidden)
                WriteStringList(writer, "hidden", hidden);
            DatabaseJson.WriteExtra(writer, group.Extra);
            writer.WriteEndObject();
        }
        else
        {
            writer.WriteNull("group");
        }

        if (view.Visible is { } visible)
            WriteStringList(writer, "visible", visible);
        if (view.Widths is { } widths)
        {
            writer.WriteStartObject("widths");
            foreach (var key in widths.Keys.Order(StringComparer.Ordinal))
            {
                writer.WritePropertyName(key);
                writer.WriteRawValue(DatabaseJson.FormatNumber(widths[key]));
            }

            writer.WriteEndObject();
        }

        if (view.Calcs is { } calcs)
        {
            writer.WriteStartObject("calcs");
            foreach (var key in calcs.Keys.Order(StringComparer.Ordinal))
                writer.WriteString(key, calcs[key]);
            writer.WriteEndObject();
        }

        if (view.ShowIcon is { } showIcon)
            writer.WriteBoolean("showIcon", showIcon);
        if (view.OpenIn is not null)
            writer.WriteString("openIn", view.OpenIn);
        if (view.OwnerBlockId is not null)
            writer.WriteString("ownerBlockId", view.OwnerBlockId);
        else
            writer.WriteNull("ownerBlockId");
        DatabaseJson.WriteExtra(writer, view.Extra);
        writer.WriteEndObject();
    }
}
