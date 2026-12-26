using Mnemo.Core.Identity;
using Mnemo.Core.Models;
using Mnemo.Infrastructure.Services.Databases.Model;
using static Mnemo.Infrastructure.Services.Databases.Model.DatabaseNames;

namespace Mnemo.Infrastructure.Services.Databases.Import;

/// <summary>A column of a CSV file as it will be imported, with its header and chosen property type.</summary>
public sealed record CsvColumn(string Name, string Type);

/// <summary>What a CSV file becomes. Holds the database record, its rows and what was changed on the way.</summary>
public sealed record CsvDatabase(DatabaseRecord Record, IReadOnlyList<NewRow> Rows, IReadOnlyList<string> Warnings);

/// <summary>
/// Turns a CSV table into a page database. The first column is the row title and every other column is a property of
/// the type <see cref="CsvTypeDetector"/> picks. One Table view shows them all.
/// </summary>
public static class CsvDatabaseBuilder
{
    /// <summary>A title longer than this is cut. A note title is one line in the sidebar.</summary>
    public const int MaxTitleLength = 1_000;

    public const string TitlesCut = "CsvTitlesCut";
    public const string TextCut = "CsvTextCut";

    /// <summary>The columns as they will be imported. Repeated header names get a number so each property can be told apart.</summary>
    public static IReadOnlyList<CsvColumn> Columns(CsvTable table) =>
        Columns(table.Header, index => CsvTypeDetector.Detect(table.Rows.Select(row => row[index])));

    internal static IReadOnlyList<CsvColumn> Columns(IReadOnlyList<string> header, Func<int, string> typeOf)
    {
        var names = UniqueNames(header);
        var columns = new List<CsvColumn>(names.Count);
        for (var i = 0; i < names.Count; i++)
        {
            var type = i == 0 ? PropertyTypes.Title : typeOf(i);
            columns.Add(new CsvColumn(names[i], type));
        }

        return columns;
    }

    public static CsvDatabase Build(CsvTable table, string databaseId, string hostNoteId, SidGenerator sids, CancellationToken cancellationToken = default)
    {
        var columns = Columns(table);
        var ids = new ItemIds(sids);
        var properties = columns.Skip(1)
            .Select(column => new DatabaseProperty(ids.Next()) { Name = column.Name, Type = column.Type, Config = new PropertyConfig() })
            .ToList();
        var record = NewDatabase.Make(databaseId, hostNoteId, PlacementPage, string.Empty, ids, columns[0].Name, properties);

        var titlesCut = false;
        var textCut = false;
        var rows = new List<NewRow>(table.Rows.Count);
        foreach (var source in table.Rows)
        {
            cancellationToken.ThrowIfCancellationRequested();
            var title = OneLine(source[0]);
            if (title.Length > MaxTitleLength)
            {
                title = Cut(title, MaxTitleLength);
                titlesCut = true;
            }

            var values = new Dictionary<string, CellValue>(StringComparer.Ordinal);
            for (var i = 1; i < columns.Count; i++)
            {
                var raw = source[i];
                if (columns[i].Type == PropertyTypes.Text && raw.Length > DatabaseLimits.TextCell)
                {
                    raw = Cut(raw, DatabaseLimits.TextCell);
                    textCut = true;
                }

                if (CsvTypeDetector.Cell(columns[i].Type, raw) is { } cell)
                    values[properties[i - 1].Id] = cell;
            }

            rows.Add(new NewRow(new Note { Title = title }, values));
        }

        var warnings = new List<string>(table.Warnings);
        if (titlesCut)
            warnings.Add(TitlesCut);
        if (textCut)
            warnings.Add(TextCut);
        return new CsvDatabase(record, rows, warnings);
    }

    /// <summary>The name with " n" after it, the name cut first when the two would pass the limit.</summary>
    private static string Numbered(string name, int n)
    {
        var suffix = " " + n.ToString(System.Globalization.CultureInfo.InvariantCulture);
        return Cut(name, DatabaseLimits.Name - suffix.Length) + suffix;
    }

    /// <summary>The text on one line. Each run of line breaks becomes a space and the ends are trimmed.</summary>
    private static string OneLine(string text) =>
        System.Text.RegularExpressions.Regex.Replace(text, "[\\r\\n]+", " ").Trim();

    /// <summary>The first <paramref name="length"/> characters, one fewer when the cut would split a surrogate pair.</summary>
    public static string Cut(string text, int length)
    {
        if (text.Length <= length)
            return text;
        return char.IsHighSurrogate(text[length - 1]) ? text[..(length - 1)] : text[..length];
    }

    private static List<string> UniqueNames(IReadOnlyList<string> header)
    {
        var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        var names = new List<string>(header.Count);
        foreach (var raw in header)
        {
            var name = Cut(OneLine(raw), DatabaseLimits.Name);
            // An empty name is shown as the type's own name. It is therefore never a repeat.
            if (name.Length > 0 && !seen.Add(name))
            {
                var n = 2;
                while (!seen.Add(Numbered(name, n)))
                    n++;
                name = Numbered(name, n);
            }

            names.Add(name);
        }

        return names;
    }
}
