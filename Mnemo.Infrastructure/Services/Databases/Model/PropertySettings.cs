namespace Mnemo.Infrastructure.Services.Databases.Model;

/// <summary>
/// What the stored <c>format</c>, <c>decimals</c>, <c>currency</c>, <c>unit</c>, <c>hour12</c> and <c>default</c> of
/// a property mean. The codec stores these keys as given and this is how a reader interprets them. Both vocabularies
/// are append only and the web registry reads the same names.
/// </summary>
public static class PropertySettings
{
    public const string NumberPlain = "plain";
    public const string NumberSeparators = "separators";
    public const string NumberPercent = "percent";
    public const string DateMedium = "medium";
    public const string DateIso = "iso";

    public const int MinDecimals = 0;
    public const int MaxDecimals = 5;

    /// <summary>
    /// Whether <paramref name="format"/> is in the vocabulary of the number or date type. Any other type has none.
    /// </summary>
    public static bool IsKnownFormat(string? type, string? format) => type switch
    {
        DatabaseNames.PropertyTypes.Number => format is NumberPlain or NumberSeparators or NumberPercent,
        DatabaseNames.PropertyTypes.Date => format is DateMedium or DateIso,
        _ => false,
    };

    /// <summary>
    /// The format a reader uses. The stored one when it is in the type's vocabulary and otherwise null, which means
    /// the type's default. An unknown name or a name of the other type reads as the default and stays in storage.
    /// </summary>
    public static string? ReadFormat(string? type, string? format) => IsKnownFormat(type, format) ? format : null;

    /// <summary>
    /// The option a new row of this status property starts with. This is the stored default while it names a live
    /// option. Otherwise the first live option in group <c>todo</c> and otherwise null.
    /// </summary>
    public static string? StatusDefaultOptionId(DatabaseProperty property)
    {
        if (property.Type != DatabaseNames.PropertyTypes.Status || property.Deleted == true)
            return null;

        var live = (property.Config?.Options ?? []).Select(e => e.Item).OfType<SelectOption>().Where(o => o.Deleted != true).ToList();
        if (property.Config?.Default is { } stored && live.Any(o => o.Id == stored))
            return stored;
        return live.FirstOrDefault(o => o.Group == DatabaseNames.StatusGroups.Todo)?.Id;
    }
}
