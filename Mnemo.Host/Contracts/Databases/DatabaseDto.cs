using System.Text.Json;
using System.Text.Json.Serialization;
using Mnemo.Infrastructure.Services.Databases.Model;

namespace Mnemo.Host.Contracts.Databases;

/// <summary>
/// A database as the web reads it. <c>Properties</c> and <c>Views</c> are the stored arrays sent as JSON. An element
/// this version could not read reaches the client as it was stored. For a <c>page</c> database <c>Title</c> is the
/// host note's title. The web keeps a copy of every shape in this file by hand in <c>mnemo-web/src/api/types.ts</c>.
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
    /// Set on the answer of a schema edit. Holds what the changed fields stored before the edit. Absent when nothing
    /// changed.
    /// </summary>
    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public JsonElement? Previous { get; init; }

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
/// One row with its note's fields, its place and its cells. <c>Cells</c> is the stored JSON object keyed by property
/// id. <c>UpdatedAt</c> is when the row's cells last changed. A note edit changes <c>ModifiedAt</c> instead.
/// <c>Orders</c> maps a view id to the row's place in that view. A view it does not name places the row by
/// <c>SortKey</c>. It is left out when empty. <c>Held</c> is true when the trash holds the row's note.
/// <c>Previous</c> is set only by a cell write. It lists what the changed cells held before.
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
/// A new row. <c>AfterRowId</c> puts it right after that row and <c>BeforeRowId</c> right before that row. It goes
/// between the two when both are set and at the end when neither is. With <c>ViewId</c> the place applies to that
/// view only and the row goes to the end of every other view. <c>Cells</c> maps property id to a cell, <c>{"t": tag,
/// "v": value}</c>. <c>Clear</c> lists property ids that start empty. This keeps a status property from taking its
/// starting option. A property in both <c>Cells</c> and <c>Clear</c> is refused.
/// </summary>
public sealed record CreateDatabaseRowDto(
    string? AfterRowId,
    string? BeforeRowId,
    Dictionary<string, JsonElement>? Cells,
    IReadOnlyList<string>? Clear = null,
    string? ViewId = null);

/// <summary>
/// Cell changes for one row. <c>Set</c> maps property id to the new cell and replaces what is stored. <c>Clear</c>
/// lists property ids to empty. A property in both ends up set. Other cells are untouched. The edit bodies in this
/// folder use <c>Set</c> and <c>Clear</c> instead of the whole object. A key that a change leaves out keeps its
/// stored value even when a newer version or another window wrote it.
/// </summary>
public sealed record SetDatabaseCellsDto(
    Dictionary<string, JsonElement>? Set,
    IReadOnlyList<string>? Clear);

/// <summary>
/// A new place for a row in the view <c>ViewId</c>, with the same meaning as on <see cref="CreateDatabaseRowDto"/>.
/// The other views keep their order.
/// </summary>
public sealed record MoveDatabaseRowDto(string? AfterRowId, string? BeforeRowId, string? ViewId = null);

/// <summary>
/// Restores a row's place in a view. <c>Set</c> is the key to write and null means no place of its own. Refused when
/// the row's key there is not <c>Expect</c>.
/// </summary>
public sealed record RestoreRowPlaceDto(string? ViewId, string? Expect, string? Set);

/// <summary>
/// A row placed in a view. <c>PreviousKey</c> is the key it had there before. Null when it had none of its own.
/// </summary>
public sealed record DatabaseRowPlacedDto(DatabaseRowDto Row, string? PreviousKey);

public sealed record RenameDatabaseDto(string? Title);

/// <summary>
/// A new database. <c>Placement</c> is <c>page</c> or <c>inline</c>. A page database is a note of its own named
/// <c>Title</c> in <c>FolderId</c>. An inline database belongs to the existing note <c>HostNoteId</c> and uses that
/// note's folder. <c>Title</c> names it. A field the placement does not use is ignored. <c>ParentNoteId</c> files a
/// page database under that note and in its folder. It is refused with an inline placement or together with
/// <c>FolderId</c>.
/// </summary>
public sealed record CreateDatabaseDto(
    string? Placement,
    string? HostNoteId,
    string? FolderId,
    string? Title,
    string? ParentNoteId = null);

/// <summary>
/// The result of creating a database. Holds the database, its host note and its rows. A new database has no rows.
/// </summary>
public sealed record DatabaseCreatedDto(
    DatabaseDto Database,
    string HostNoteId,
    IReadOnlyList<DatabaseRowDto> Rows);

/// <summary>
/// One database in the list without its properties or views. It is enough to name it in a picker and show whether it
/// is live. For a <c>page</c> database <c>Title</c> is the host note's title.
/// </summary>
public sealed record DatabaseListItemDto(
    string Id,
    string Title,
    string Placement,
    string HostNoteId,
    bool IsLive,
    DateTimeOffset UpdatedAt);

/// <summary>The notes to move to the trash. All must be rows of one database.</summary>
public sealed record TrashDatabaseRowsDto(IReadOnlyList<string>? NoteIds, Dictionary<string, TrashRowExpectDto>? Expect = null);

/// <summary>What a caller believes a row still holds. A row that holds something else is left alone.</summary>
public sealed record TrashRowExpectDto(Dictionary<string, JsonElement>? Values, string? Title);

/// <summary>
/// The result of a batch row trash. <c>Skipped</c> lists requested rows that were already in the trash or are not
/// rows of the database. <c>Action</c> leaves them out. <c>Changed</c> lists rows kept because of <c>Expect</c>.
/// Their cells or title differ or their page has text by now.
/// </summary>
public sealed record TrashDatabaseRowsResultDto(TrashActionDto Action, IReadOnlyList<string> Skipped, IReadOnlyList<string>? Changed = null);

/// <summary>
/// The body of <c>POST /api/databases/{id}/schema/restore</c>. Each change is an object that is read by its
/// <c>kind</c>.
/// </summary>
public sealed record SchemaRestoreDto(IReadOnlyList<JsonElement>? Changes);

/// <summary>
/// A change that a restore skipped. <c>Reason</c> is <c>changed</c>, <c>deleted</c> or <c>invalid</c>.
/// </summary>
public sealed record SchemaRestoreSkipDto(int Index, string Reason);

/// <summary>
/// The result of a schema restore. Holds the database and the indexes of the applied and skipped changes.
/// </summary>
public sealed record SchemaRestoreResultDto(DatabaseDto Database, IReadOnlyList<int> Applied, IReadOnlyList<SchemaRestoreSkipDto> Skipped);

/// <summary>
/// The value a cell or title held before a write replaced it. A title has the <c>PropertyId</c> <c>title</c> and a
/// JSON string as <c>Value</c>. <c>Value</c> is null when the cell was empty.
/// </summary>
public sealed record CellPreviousDto(string NoteId, string PropertyId, JsonElement? Value);

/// <summary>
/// One item a batch left alone. <c>PropertyId</c> is empty when the whole row was skipped. <c>Reason</c> is
/// <c>missing</c>, <c>held</c>, <c>readonly</c>, <c>changed</c>, <c>deleted</c> or <c>option</c>.
/// </summary>
public sealed record BatchSkipDto(string NoteId, string PropertyId, string Reason);

/// <summary>
/// The changes to one existing row. <c>Set</c> maps property id to a cell. A select or status cell may carry
/// <c>optionName</c> and a multi cell <c>optionNames</c> instead of or after its ids. <c>Expect</c> maps property id
/// to the cell the caller believes is stored. Null means no cell. Its <c>title</c> key holds the expected title.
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

/// <summary>An option to add to a select or multi property.</summary>
public sealed record BatchNewOptionDto(string? Name, string? Color);

/// <summary>Many cell, title and row changes of one database in one transaction.</summary>
public sealed record DatabaseBatchDto(
    IReadOnlyList<BatchWriteDto>? Writes,
    BatchNewRowsDto? NewRows,
    Dictionary<string, List<BatchNewOptionDto>>? NewOptions,
    bool? Guarded);

/// <summary>
/// The result of a batch. <c>Rows</c> holds every changed or created row. Above a thousand it is empty and
/// <c>Refetch</c> is true. <c>Database</c> is set when options were added.
/// </summary>
public sealed record DatabaseBatchResultDto(
    IReadOnlyList<DatabaseRowDto> Rows,
    IReadOnlyList<string> Created,
    IReadOnlyList<CellPreviousDto> Previous,
    IReadOnlyList<BatchSkipDto> Skipped,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] DatabaseDto? Database,
    [property: JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)] bool? Refetch);
