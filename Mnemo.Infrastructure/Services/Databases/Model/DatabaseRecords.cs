using System.Text.Json;
using Mnemo.Core.Models;

namespace Mnemo.Infrastructure.Services.Databases.Model;

/// <summary>
/// A database with its columns, views and host note. Times are UTC. A top-level field that a newer version added is
/// kept in <see cref="Extra"/> and written back.
/// </summary>
public sealed record DatabaseRecord(
    string Id,
    string HostNoteId,
    string Placement,
    string Title,
    IReadOnlyList<Element<DatabaseProperty>> Properties,
    IReadOnlyList<Element<DatabaseView>> Views,
    DateTimeOffset CreatedAt,
    DateTimeOffset UpdatedAt)
{
    public IReadOnlyDictionary<string, JsonElement>? Extra { get; init; }
}

/// <summary>
/// One row of a database. The row's content is a note. This holds its place in the database, its cells and a copy of
/// the note fields a table shows. <see cref="SortKey"/> is its place in every view without an entry in
/// <see cref="Orders"/>. <see cref="CreatedAt"/> is null when the note is not on this device.
/// </summary>
public sealed record DatabaseRow(
    string NoteId,
    string DatabaseId,
    string SortKey,
    IReadOnlyDictionary<string, CellValue> Values,
    DateTimeOffset UpdatedAt)
{
    private static readonly IReadOnlyDictionary<string, string> NoOrders = new Dictionary<string, string>();

    /// <summary>The key of the row by view id, for the views it was placed in.</summary>
    public IReadOnlyDictionary<string, string> Orders { get; init; } = NoOrders;

    /// <summary>
    /// The key that places the row in a view. A null id is for a database without views and gives
    /// <see cref="SortKey"/>.
    /// </summary>
    public string KeyIn(string? viewId) => viewId is not null && Orders.TryGetValue(viewId, out var key) ? key : SortKey;

    /// <summary>The entries of <see cref="Orders"/> for the given views.</summary>
    public IReadOnlyDictionary<string, string> OrdersIn(IReadOnlySet<string> viewIds) =>
        Orders.Where(entry => viewIds.Contains(entry.Key)).ToDictionary(entry => entry.Key, entry => entry.Value, StringComparer.Ordinal);

    public string Title { get; init; } = string.Empty;

    public string? Emoji { get; init; }

    public DateTimeOffset? CreatedAt { get; init; }

    public DateTimeOffset? ModifiedAt { get; init; }

    public IReadOnlyDictionary<string, JsonElement>? Extra { get; init; }
}

/// <summary>The first rows of a database and how many it has in all.</summary>
public sealed record FirstRows(IReadOnlyList<DatabaseRow> Rows, int Total);

/// <summary>
/// A row to create with its note and cells. The store sets the note's parent and folder from the host.
/// </summary>
public sealed record NewRow(Note Note, IReadOnlyDictionary<string, CellValue>? Values = null);

/// <summary>
/// A row put in a place of one view and the key it had there before. <see cref="PreviousKey"/> is null when it had
/// none of its own.
/// </summary>
public sealed record RowPlaced(DatabaseRow Row, string? PreviousKey);

/// <summary>Gives the view <paramref name="ToViewId"/> the row order of the view <paramref name="FromViewId"/>.</summary>
public sealed record ViewOrderCopy(string FromViewId, string ToViewId);

/// <summary>What creating a database made.</summary>
public sealed record DatabaseCreated(DatabaseRecord Database, IReadOnlyList<DatabaseRow> Rows);
