using System.Text.Json;
using System.Text.Json.Serialization;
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
    /// <summary>
    /// On the answer of a schema edit: the stored values of the fields the edit changed, before it. Absent
    /// when nothing changed.
    /// </summary>
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public JsonElement? Previous { get; init; }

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
/// <c>ModifiedAt</c> instead. <c>Orders</c> maps a view id to the row's place in that view, and a view it
/// does not name places the row by <c>SortKey</c>. It is left out when empty. <c>Held</c> is true when the trash holds the row's note. <c>Previous</c> is set
/// only by a cell write, and lists what the cells it changed held before. Hand-mirrored in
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
    bool Held,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] IReadOnlyList<CellPreviousDto>? Previous = null,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] IReadOnlyDictionary<string, string>? Orders = null)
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
        held,
        Orders: row.Orders.Count > 0 ? row.Orders : null);
}

/// <summary>
/// A new row. With <c>AfterRowId</c> it goes right after that row, with <c>BeforeRowId</c> right before
/// that row, with both between them, and with neither at the end. With <c>ViewId</c> that place is in the
/// view alone and the row goes to the end of every other view. <c>Cells</c> maps property id to a
/// cell, <c>{"t": tag, "v": value}</c>. <c>Clear</c> lists property ids that start empty, which keeps a
/// status property from taking its starting option. A property in both <c>Cells</c> and <c>Clear</c> is
/// refused.
/// </summary>
public sealed record CreateDatabaseRowDto(
    string? AfterRowId,
    string? BeforeRowId,
    Dictionary<string, JsonElement>? Cells,
    IReadOnlyList<string>? Clear = null,
    string? ViewId = null);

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

/// <summary>
/// A new place for a row, with the same meaning as on <see cref="CreateDatabaseRowDto"/>. With <c>ViewId</c>
/// the row moves in that view alone and the answer is a <see cref="DatabaseRowPlacedDto"/>. Without it the
/// row moves in every view it has no place of its own in and the answer is the row.
/// </summary>
public sealed record MoveDatabaseRowDto(string? AfterRowId, string? BeforeRowId, string? ViewId = null);

/// <summary>
/// Puts back a row's place in a view: the key <c>Set</c>, or no place of its own when that is null. Refused
/// when the row's key there is not <c>Expect</c>.
/// </summary>
public sealed record RestoreRowPlaceDto(string? ViewId, string? Expect, string? Set);

/// <summary>A row placed in a view, and the key it had there before, null when it had none of its own.</summary>
public sealed record DatabaseRowPlacedDto(DatabaseRowDto Row, string? PreviousKey);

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
/// What creating a database made: the database, the note that hosts it and its rows,
/// of which a new database has none.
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
public sealed record TrashDatabaseRowsDto(IReadOnlyList<string>? NoteIds, Dictionary<string, TrashRowExpectDto>? Expect = null);

/// <summary>What a caller believes a row still holds. A row that holds something else is left alone.</summary>
public sealed record TrashRowExpectDto(Dictionary<string, JsonElement>? Values, string? Title);

/// <summary>
/// What a batch row trash did. <c>Skipped</c> lists the requested rows the trash already held or that are
/// not rows of the database, which are left out of <c>Action</c>. <c>Changed</c> lists the rows an
/// <c>Expect</c> kept out because their updated time or title differs. Hand-mirrored in <c>mnemo-web/src/api/types.ts</c>; the C# side is
/// authoritative.
/// </summary>
public sealed record TrashDatabaseRowsResultDto(TrashActionDto Action, IReadOnlyList<string> Skipped, IReadOnlyList<string>? Changed = null);

/// <summary>The body of <c>POST /api/databases/{id}/schema/restore</c>. Each change is an object, read by its <c>kind</c>.</summary>
public sealed record SchemaRestoreDto(IReadOnlyList<JsonElement>? Changes);

/// <summary>A change a restore left alone and why: <c>changed</c>, <c>deleted</c> or <c>invalid</c>.</summary>
public sealed record SchemaRestoreSkipDto(int Index, string Reason);

/// <summary>What a schema restore did: the database, the indexes of the changes applied and those skipped.</summary>
public sealed record SchemaRestoreResultDto(DatabaseDto Database, IReadOnlyList<int> Applied, IReadOnlyList<SchemaRestoreSkipDto> Skipped);

/// <summary>
/// The value a cell or title held before a write replaced it. <c>PropertyId</c> is <c>title</c> for a
/// title, whose <c>Value</c> is then a JSON string. <c>Value</c> is null when the cell was empty. Hand-mirrored in
/// <c>mnemo-web/src/api/types.ts</c>; the C# side is authoritative.
/// </summary>
public sealed record CellPreviousDto(string NoteId, string PropertyId, JsonElement? Value);

/// <summary>
/// One item a batch left alone. <c>PropertyId</c> is empty when the whole row was skipped. <c>Reason</c> is
/// <c>missing</c>, <c>held</c>, <c>readonly</c>, <c>changed</c>, <c>deleted</c> or <c>option</c>.
/// </summary>
public sealed record BatchSkipDto(string NoteId, string PropertyId, string Reason);

/// <summary>
/// The changes to one existing row. <c>Set</c> maps property id to a cell, which for a select, status or
/// multi cell may carry <c>optionName</c> (select, status) or <c>optionNames</c> (multi) instead of or after
/// its ids. <c>Expect</c> maps property id to the cell the caller believes is stored, or null for none, and
/// its <c>title</c> key to the title it believes.
/// </summary>
public sealed record BatchWriteDto(
    string? NoteId,
    Dictionary<string, JsonElement>? Set,
    IReadOnlyList<string>? Clear,
    string? Title,
    Dictionary<string, JsonElement>? Expect);

/// <summary>The note a copy of a database goes in.</summary>
public sealed record DuplicateDatabaseDto(string? HostNoteId);

public sealed record DatabaseCopyDto(string Id);

/// <summary>One row a batch creates.</summary>
public sealed record BatchNewRowDto(string? Title, Dictionary<string, JsonElement>? Set, IReadOnlyList<string>? Clear = null);

/// <summary>New rows placed after <c>AfterRowId</c>, or at the end. With <c>ViewId</c> that place is in the view alone.</summary>
public sealed record BatchNewRowsDto(string? AfterRowId, IReadOnlyList<BatchNewRowDto>? Rows, string? ViewId = null);

/// <summary>An option to mint on a select or multi property.</summary>
public sealed record BatchNewOptionDto(string? Name, string? Color);

/// <summary>Many cell, title and row changes of one database in one transaction. Hand-mirrored in <c>mnemo-web/src/api/types.ts</c>.</summary>
public sealed record DatabaseBatchDto(
    IReadOnlyList<BatchWriteDto>? Writes,
    BatchNewRowsDto? NewRows,
    Dictionary<string, List<BatchNewOptionDto>>? NewOptions,
    bool? Guarded);

/// <summary>
/// What a batch did. <c>Rows</c> holds every changed or created row, or is empty with <c>Refetch</c> true
/// when there are more than a thousand. <c>Database</c> is set when options were minted.
/// </summary>
public sealed record DatabaseBatchResultDto(
    IReadOnlyList<DatabaseRowDto> Rows,
    IReadOnlyList<string> Created,
    IReadOnlyList<CellPreviousDto> Previous,
    IReadOnlyList<BatchSkipDto> Skipped,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] DatabaseDto? Database,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] bool? Refetch);
