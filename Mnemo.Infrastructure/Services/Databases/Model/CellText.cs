using System.Globalization;
using static Mnemo.Infrastructure.Services.Databases.Model.DatabaseNames;

namespace Mnemo.Infrastructure.Services.Databases.Model;

/// <summary>
/// The plain text of a cell that exports write: CSV, Markdown, front matter and PDF. It does not depend on the
/// locale or the property's format, so a file reads back the same on any machine. The web <c>textForm</c> writes
/// the same text, and both read the <c>text</c> cases of <c>value-vectors.json</c>.
/// </summary>
public static class CellText
{
    public static string Of(DatabaseProperty property, DatabaseRow row)
    {
        ArgumentNullException.ThrowIfNull(property);
        ArgumentNullException.ThrowIfNull(row);
        var type = property.Type;
        switch (type)
        {
            case PropertyTypes.Title:
                return row.Title;
            case PropertyTypes.Created:
                return row.CreatedAt is { } created ? Instant(created) : string.Empty;
            case PropertyTypes.Edited:
                // Last edited is the later of a note edit and a cell edit, as the web reads it.
                return Instant(row.ModifiedAt is { } modified && modified > row.UpdatedAt ? modified : row.UpdatedAt);
        }

        if (type is null || PropertyTypes.ValueTagOf(type) is null)
            return string.Empty;

        var cell = row.Values.TryGetValue(property.Id, out var stored)
            ? CellConversion.Convert(stored, type, property.Config?.Options)
            : null;
        return cell switch
        {
            null => type == PropertyTypes.Check ? "false" : string.Empty,
            TextCell text => text.Value,
            NumberCell number => DatabaseJson.FormatNumber(number.Value),
            OptionCell option => OptionName(property, option.OptionId),
            MultiCell multi => string.Join(", ", multi.OptionIds.Select(id => OptionName(property, id)).Where(name => name.Length > 0)),
            DateCell date => date.Value.End is { } end ? $"{date.Value.Start}/{end}" : date.Value.Start,
            CheckCell check => check.Value ? "true" : "false",
            _ => string.Empty,
        };
    }

    private static string OptionName(DatabaseProperty property, string id) =>
        (property.Config?.Options ?? [])
            .Select(element => element.Item)
            .FirstOrDefault(option => option is not null && option.Id == id && option.Deleted != true)?.Name ?? string.Empty;

    private static string Instant(DateTimeOffset at) =>
        at.UtcDateTime.ToString("yyyy-MM-dd'T'HH:mm:ss'Z'", CultureInfo.InvariantCulture);
}
