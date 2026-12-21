using Mnemo.Core.Models;
using Mnemo.Core.Services;
using Mnemo.Infrastructure.Services.Databases.Model;
using Mnemo.Infrastructure.Services.Databases.Persistence;
using static Mnemo.Infrastructure.Services.Databases.Model.DatabaseNames;

namespace Mnemo.Infrastructure.Services.Databases.Export;

/// <summary>The rows and properties a database shows in the app, by id and in order.</summary>
public sealed record DatabaseShown(IReadOnlyList<string> RowIds, IReadOnlyList<string> PropertyIds);

public static class DatabaseTables
{
    /// <summary>The rows a PDF preview prints of each database. Typst takes about 30 s for 10,000 rows.</summary>
    public const int PreviewRows = 500;

    /// <summary>
    /// The properties a first view exports. These are its visible live properties in order, or every live property
    /// when it has no list. The title is moved or added to the front. Deleted properties are left out. The web's
    /// <c>visiblePropertiesOf</c> follows the same rule.
    /// </summary>
    public static IReadOnlyList<DatabaseProperty> Exported(DatabaseRecord record)
    {
        ArgumentNullException.ThrowIfNull(record);
        var live = LiveProperties(record);
        var byId = live.ToDictionary(property => property.Id, StringComparer.Ordinal);
        var view = FirstView(record);
        var shown = view?.Visible is { } visible
            ? visible.Distinct(StringComparer.Ordinal).Select(id => byId.GetValueOrDefault(id)).OfType<DatabaseProperty>().ToList()
            : live;
        var title = live.FirstOrDefault(property => property.Type == PropertyTypes.Title);
        var rest = shown.Where(property => property.Type != PropertyTypes.Title);
        return title is null ? rest.ToList() : [title, .. rest];
    }

    /// <summary>
    /// The header of a property stored without a name. It is the type name the table shows in the app's language,
    /// like the web's <c>propertyLabel</c>. Empty for a type this version does not know.
    /// </summary>
    public static Func<DatabaseProperty, string> DefaultNames(ILocalizationService? localization) => property =>
    {
        if (!PropertyTypes.IsKnown(property.Type))
            return string.Empty;
        var type = property.Type!;
        var key = "DatabasePropertyType" + char.ToUpperInvariant(type[0]) + type[1..];
        var label = localization?.T(key, "NotesEditor");
        return string.IsNullOrEmpty(label) || label == key ? char.ToUpperInvariant(type[0]) + type[1..] : label;
    };

    /// <summary>
    /// The first tab in web tab order. That is the lowest order by code unit. A view with no order comes first and
    /// ties go by stored position.
    /// </summary>
    public static DatabaseView? FirstView(DatabaseRecord record) =>
        record.Views
            .Select(element => element.Item)
            .OfType<DatabaseView>()
            .OrderBy(view => view.Order ?? string.Empty, StringComparer.Ordinal)
            .FirstOrDefault();

    /// <summary>
    /// The rows in the manual order of the first view with ties by note id. The view's sorts and filters are not
    /// applied.
    /// </summary>
    public static IReadOnlyList<DatabaseRow> InFirstViewOrder(DatabaseRecord record, IReadOnlyList<DatabaseRow> rows)
    {
        ArgumentNullException.ThrowIfNull(record);
        ArgumentNullException.ThrowIfNull(rows);
        var viewId = FirstView(record)?.Id;
        return [.. rows.OrderBy(row => row.KeyIn(viewId), StringComparer.Ordinal).ThenBy(row => row.NoteId, StringComparer.Ordinal)];
    }

    private static List<DatabaseProperty> LiveProperties(DatabaseRecord record) =>
        record.Properties
            .Select(element => element.Item)
            .OfType<DatabaseProperty>()
            .Where(property => property.Deleted != true)
            .GroupBy(property => property.Id, StringComparer.Ordinal)
            .Select(group => group.First())
            .ToList();

    public static DatabaseTable Build(DatabaseRecord record, IReadOnlyList<DatabaseRow> rows, Func<DatabaseProperty, string> nameOf) =>
        Build(record, rows, Exported(record), nameOf);

    /// <summary>
    /// The rows and properties that <paramref name="shown"/> names, in its order. Ids this database does not have are
    /// left out. The first view's properties are used when none of the properties is known. Rows have no such
    /// fallback because the app shows none for a view with no rows.
    /// </summary>
    public static (IReadOnlyList<DatabaseRow> Rows, IReadOnlyList<DatabaseProperty> Properties) Pick(
        DatabaseRecord record,
        IReadOnlyList<DatabaseRow> rows,
        DatabaseShown shown)
    {
        ArgumentNullException.ThrowIfNull(record);
        ArgumentNullException.ThrowIfNull(rows);
        ArgumentNullException.ThrowIfNull(shown);
        var rowsById = new Dictionary<string, DatabaseRow>(StringComparer.Ordinal);
        foreach (var row in rows)
            rowsById.TryAdd(row.NoteId, row);
        var picked = shown.RowIds.Distinct(StringComparer.Ordinal).Select(id => rowsById.GetValueOrDefault(id)).OfType<DatabaseRow>().ToList();
        var live = LiveProperties(record).ToDictionary(property => property.Id, StringComparer.Ordinal);
        var properties = shown.PropertyIds.Distinct(StringComparer.Ordinal).Select(id => live.GetValueOrDefault(id)).OfType<DatabaseProperty>().ToList();
        return (picked, properties.Count > 0 ? properties : Exported(record));
    }

    private static DatabaseTable Build(DatabaseRecord record, IReadOnlyList<DatabaseRow> rows, IReadOnlyList<DatabaseProperty> properties, Func<DatabaseProperty, string> nameOf)
    {
        ArgumentNullException.ThrowIfNull(rows);
        ArgumentNullException.ThrowIfNull(nameOf);
        var header = properties.Select(property => string.IsNullOrWhiteSpace(property.Name) ? nameOf(property) : property.Name!).ToList();
        var body = rows.Select(row => (IReadOnlyList<string>)properties.Select(property => CellText.Of(property, row)).ToList()).ToList();
        return new DatabaseTable(record.Placement == PlacementPage ? string.Empty : record.Title, header, body);
    }

    /// <summary>
    /// The table of every database that a Database block in <paramref name="blocks"/> names, nested blocks included,
    /// keyed by database id. A database that does not exist is left out so its block writes nothing. With
    /// <paramref name="maxRows"/> a longer database keeps its first rows and gets the line from
    /// <paramref name="cutNote"/>. It receives the kept and total row counts. A database in <paramref name="shown"/>
    /// prints the rows and properties named there in that order.
    /// </summary>
    public static async Task<IReadOnlyDictionary<string, DatabaseTable>> ForBlocksAsync(
        IDatabaseStore store,
        IEnumerable<Block> blocks,
        Func<DatabaseProperty, string> nameOf,
        CancellationToken cancellationToken = default,
        int? maxRows = null,
        Func<int, int, string>? cutNote = null,
        IReadOnlyDictionary<string, DatabaseShown>? shown = null)
    {
        ArgumentNullException.ThrowIfNull(store);
        var tables = new Dictionary<string, DatabaseTable>(StringComparer.Ordinal);
        foreach (var id in DatabaseIds(blocks).Distinct(StringComparer.Ordinal))
        {
            if (await store.GetAsync(id, cancellationToken).ConfigureAwait(false) is not { } record)
                continue;
            var rows = InFirstViewOrder(record, await store.ListRowsAsync(id, cancellationToken).ConfigureAwait(false));
            var properties = Exported(record);
            if (shown is not null && shown.TryGetValue(id, out var view))
                (rows, properties) = Pick(record, rows, view);
            if (maxRows is { } max && rows.Count > max)
                tables[id] = Build(record, rows.Take(max).ToList(), properties, nameOf) with { Note = cutNote?.Invoke(max, rows.Count) };
            else
                tables[id] = Build(record, rows, properties, nameOf);
        }

        return tables;
    }

    private static IEnumerable<string> DatabaseIds(IEnumerable<Block> blocks)
    {
        foreach (var block in blocks)
        {
            if (block.Type == BlockType.Database && block.Payload is DatabasePayload payload && !string.IsNullOrEmpty(payload.DatabaseId))
                yield return payload.DatabaseId;
            if (block.Children is { Count: > 0 } children)
            {
                foreach (var id in DatabaseIds(children))
                    yield return id;
            }
        }
    }
}
