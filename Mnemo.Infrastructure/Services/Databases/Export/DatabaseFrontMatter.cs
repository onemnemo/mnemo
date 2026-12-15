using System.Globalization;
using System.Text;
using Mnemo.Infrastructure.Services.Databases.Model;
using static Mnemo.Infrastructure.Services.Databases.Model.DatabaseNames;

namespace Mnemo.Infrastructure.Services.Databases.Export;

/// <summary>
/// A row's properties as YAML front matter. Obsidian and other Markdown tools read it. It holds the properties of the
/// database's first view except the title because the title names the note. Values are in the text form of
/// <see cref="CellText"/>. Keys are quoted. Numbers and checkboxes are bare, multi-select is a list of quoted names
/// and everything else is a quoted string. An empty value is <c>""</c> so every key is present.
/// </summary>
public static class DatabaseFrontMatter
{
    public static string Write(DatabaseRecord record, DatabaseRow row, Func<DatabaseProperty, string> nameOf)
    {
        ArgumentNullException.ThrowIfNull(record);
        ArgumentNullException.ThrowIfNull(row);
        ArgumentNullException.ThrowIfNull(nameOf);
        var sb = new StringBuilder("---\n");
        var keys = new HashSet<string>(StringComparer.Ordinal);
        foreach (var property in DatabaseTables.Exported(record).Where(property => property.Type != PropertyTypes.Title))
        {
            var name = string.IsNullOrWhiteSpace(property.Name) ? nameOf(property) : property.Name!.Trim();
            var key = name;
            for (var n = 2; !keys.Add(key); n++)
                key = $"{name} {n.ToString(CultureInfo.InvariantCulture)}";
            sb.Append(Quote(key)).Append(": ").Append(Value(property, row)).Append('\n');
        }

        return sb.Append("---\n").ToString();
    }

    private static string Value(DatabaseProperty property, DatabaseRow row)
    {
        var text = CellText.Of(property, row);
        switch (property.Type)
        {
            case PropertyTypes.Number when text.Length > 0:
            case PropertyTypes.Check:
                return text;
            case PropertyTypes.Multi:
                var cell = row.Values.TryGetValue(property.Id, out var stored) ? CellConversion.Convert(stored, PropertyTypes.Multi, property.Config?.Options) : null;
                var names = cell is MultiCell multi ? NamesOf(property, multi) : [];
                return "[" + string.Join(", ", names.Select(Quote)) + "]";
            default:
                return Quote(text);
        }
    }

    private static List<string> NamesOf(DatabaseProperty property, MultiCell multi)
    {
        var live = (property.Config?.Options ?? []).Select(element => element.Item).OfType<SelectOption>().Where(option => option.Deleted != true).ToList();
        return multi.OptionIds
            .Select(id => live.FirstOrDefault(option => option.Id == id)?.Name)
            .Where(name => !string.IsNullOrEmpty(name))
            .Select(name => name!)
            .ToList();
    }

    /// <summary>
    /// A YAML double-quoted scalar. Backslash and quote are escaped and control characters are written as escapes.
    /// </summary>
    private static string Quote(string text)
    {
        var sb = new StringBuilder("\"");
        foreach (var ch in text)
        {
            switch (ch)
            {
                case '\\': sb.Append("\\\\"); break;
                case '"': sb.Append("\\\""); break;
                case '\n': sb.Append("\\n"); break;
                case '\r': sb.Append("\\r"); break;
                case '\t': sb.Append("\\t"); break;
                default:
                    if (char.IsControl(ch) || ch is '\u2028' or '\u2029' or '\u0085')
                        sb.Append("\\u").Append(((int)ch).ToString("x4", CultureInfo.InvariantCulture));
                    else
                        sb.Append(ch);
                    break;
            }
        }

        return sb.Append('"').ToString();
    }
}
