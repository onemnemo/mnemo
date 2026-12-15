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
    public string Title { get; init; } = string.Empty;

    public string? Emoji { get; init; }

    public DateTimeOffset? CreatedAt { get; init; }

    public DateTimeOffset? ModifiedAt { get; init; }

    public IReadOnlyDictionary<string, JsonElement>? Extra { get; init; }
}

/// <summary>
/// A row to create with its note and cells. The store sets the note's parent and folder from the host.
/// </summary>
public sealed record NewRow(Note Note, IReadOnlyDictionary<string, CellValue>? Values = null);

/// <summary>What creating a database made.</summary>
public sealed record DatabaseCreated(DatabaseRecord Database, IReadOnlyList<DatabaseRow> Rows);
