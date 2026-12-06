using System.Text.Json;
using Mnemo.Infrastructure.Services.Databases.Model;

namespace Mnemo.Host.Contracts.Databases;

/// <summary>
/// A database as the web reads it. <c>Properties</c> and <c>Views</c> are the stored JSON arrays, sent as
/// JSON and not as text, so an element this build could not read reaches the client as it was stored.
/// For a <c>page</c> database <c>Title</c> is the host note's title. Hand-mirrored in
/// <c>mnemo-web/src/api/types.ts</c>; the C# side is authoritative.
/// </summary>
public sealed record DatabaseDto(
    string Id,
    string Title,
    string Placement,
    string HostNoteId,
    bool IsLive,
    JsonElement Properties,
    JsonElement Views,
    DateTimeOffset CreatedAt,
    DateTimeOffset UpdatedAt)
{
    /// <summary>The wire shape of a stored database.</summary>
    public static DatabaseDto FromModel(DatabaseRecord record, string title, bool isLive) => new(
        record.Id,
        title,
        record.Placement,
        record.HostNoteId,
        isLive,
        ParseJson(DatabaseSchemaCodec.EncodeProperties(record.Properties)),
        ParseJson(DatabaseSchemaCodec.EncodeViews(record.Views)),
        record.CreatedAt,
        record.UpdatedAt);

    internal static JsonElement ParseJson(string json)
    {
        using var document = JsonDocument.Parse(json);
        return document.RootElement.Clone();
    }
}

/// <summary>
/// One row: the fields of its note a table shows, its place, and its cells as the stored JSON object
/// keyed by property id. <c>UpdatedAt</c> is when the row's cells last changed; a note edit changes
/// <c>ModifiedAt</c> instead. <c>Held</c> is true when the trash holds the row's note. Hand-mirrored in
/// <c>mnemo-web/src/api/types.ts</c>; the C# side is authoritative.
/// </summary>
public sealed record DatabaseRowDto(
    string NoteId,
    string Title,
    string? Emoji,
    DateTimeOffset? CreatedAt,
    DateTimeOffset? ModifiedAt,
    DateTimeOffset UpdatedAt,
    string SortKey,
    JsonElement Values,
    bool Held)
{
    /// <summary>The wire shape of a stored row.</summary>
    public static DatabaseRowDto FromModel(DatabaseRow row, bool held) => new(
        row.NoteId,
        row.Title,
        row.Emoji,
        row.CreatedAt,
        row.ModifiedAt,
        row.UpdatedAt,
        row.SortKey,
        DatabaseDto.ParseJson(CellValueCodec.EncodeValues(row.Values)),
        held);
}

/// <summary>
/// A new row. With <c>AfterRowId</c> it goes right after that row, with <c>BeforeRowId</c> right before
/// that row, with both between them, and with neither at the end. <c>Cells</c> maps property id to a
/// cell, <c>{"t": tag, "v": value}</c>. <c>Clear</c> lists property ids that start empty, which keeps a
/// status property from taking its starting option. A property in both <c>Cells</c> and <c>Clear</c> is
/// refused.
/// </summary>
public sealed record CreateDatabaseRowDto(
    string? AfterRowId,
    string? BeforeRowId,
    Dictionary<string, JsonElement>? Cells,
    IReadOnlyList<string>? Clear = null);

/// <summary>
/// Cell changes for one row. <c>Set</c> maps property id to the new cell and replaces what is stored;
/// <c>Clear</c> lists property ids to empty. A property named in both ends up set. Cells of other
/// properties are untouched. The edit bodies in this folder take <c>Set</c> and <c>Clear</c> like this
/// instead of the whole object, so a key a change leaves out keeps its stored value, also one written by
/// a newer build or another window.
/// </summary>
public sealed record SetDatabaseCellsDto(
    Dictionary<string, JsonElement>? Set,
    IReadOnlyList<string>? Clear);

/// <summary>A new place for a row, with the same meaning as on <see cref="CreateDatabaseRowDto"/>.</summary>
public sealed record MoveDatabaseRowDto(string? AfterRowId, string? BeforeRowId);

/// <summary>A new title for a database.</summary>
public sealed record RenameDatabaseDto(string? Title);

/// <summary>
/// A new database. <c>Placement</c> is <c>page</c> (the database is a note of its own, in
/// <c>FolderId</c> and named <c>Title</c>) or <c>inline</c> (it belongs to the existing note
/// <c>HostNoteId</c>, which sets the folder, and <c>Title</c> names the database). A field the placement
/// does not use is ignored, except that <c>ParentNoteId</c>, which files a page database under that note
/// and in its folder, is refused with an inline placement or together with <c>FolderId</c>.
/// </summary>
public sealed record CreateDatabaseDto(
    string? Placement,
    string? HostNoteId,
    string? FolderId,
    string? Title,
    string? ParentNoteId = null);

/// <summary>
/// What creating a database made: the database, the note that hosts it and the rows it starts with.
/// Hand-mirrored in <c>mnemo-web/src/api/types.ts</c>; the C# side is authoritative.
/// </summary>
public sealed record DatabaseCreatedDto(
    DatabaseDto Database,
    string HostNoteId,
    IReadOnlyList<DatabaseRowDto> Rows);

/// <summary>
/// One database in the list: enough to name it in a picker and say whether it is live, without its
/// properties or views. For a <c>page</c> database <c>Title</c> is the host note's title. Hand-mirrored in
/// <c>mnemo-web/src/api/types.ts</c>; the C# side is authoritative.
/// </summary>
public sealed record DatabaseListItemDto(
    string Id,
    string Title,
    string Placement,
    string HostNoteId,
    bool IsLive,
    DateTimeOffset UpdatedAt);

/// <summary>The notes to move to the trash, all rows of one database.</summary>
public sealed record TrashDatabaseRowsDto(IReadOnlyList<string>? NoteIds);

/// <summary>
/// What a batch row trash did. <c>Skipped</c> lists the requested rows the trash already held, which
/// are left out of <c>Action</c>. Hand-mirrored in <c>mnemo-web/src/api/types.ts</c>; the C# side is
/// authoritative.
/// </summary>
public sealed record TrashDatabaseRowsResultDto(TrashActionDto Action, IReadOnlyList<string> Skipped);
