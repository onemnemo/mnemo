using Mnemo.Core.Models;
using Mnemo.Infrastructure.Services.Databases.Model;

namespace Mnemo.Infrastructure.Services.Databases.Persistence;

/// <summary>
/// Storage for databases and their rows. Every write goes through the note store's gate and transaction. A database,
/// its notes and the note index then commit together or not at all.
/// </summary>
/// <remarks>
/// A callback given to an update runs inside that gate and must not call a store. Unless a method says otherwise it
/// counts a row whose note is in the trash or not on this device yet. A write that is refused has written nothing.
/// </remarks>
public interface IDatabaseStore
{
    /// <summary>
    /// Creates the tables and brings them to the current version. Safe to call again and from several places at once.
    /// Throws when the file cannot be opened and a later call tries again.
    /// </summary>
    Task InitializeAsync(CancellationToken cancellationToken = default);

    /// <summary>
    /// Raised after a write of this store commits and changed something. The bookkeeping a note save does for databases
    /// does not raise it. A handler that throws is logged and never fails the write.
    /// </summary>
    event EventHandler<DatabaseCommit>? Committed;

    /// <summary>The database with this id, or null when there is none.</summary>
    Task<DatabaseRecord?> GetAsync(string id, CancellationToken cancellationToken = default);

    /// <summary>Every database, in id order. Empty when there are none. One that cannot be read is logged and left out.</summary>
    Task<IReadOnlyList<DatabaseRecord>> ListAsync(CancellationToken cancellationToken = default);

    /// <summary>
    /// Whether any database exists. It does not initialize the store. A file with no database table has none. Any
    /// other failure throws.
    /// </summary>
    Task<bool> AnyExistAsync(CancellationToken cancellationToken = default);

    /// <summary>
    /// The database id of every row by note id. It does not initialize the store. A store that failed to start
    /// therefore throws here.
    /// </summary>
    Task<IReadOnlyDictionary<string, string>> ListRowDatabaseIdsAsync(CancellationToken cancellationToken = default);

    /// <summary>
    /// The database id of every note that is the page of a database. The oldest one counts when a page has several.
    /// Like <see cref="ListRowDatabaseIdsAsync"/> it does not initialize the store.
    /// </summary>
    Task<IReadOnlyDictionary<string, string>> ListPageDatabaseIdsAsync(CancellationToken cancellationToken = default);

    /// <summary>The id of the database a note is the page of, or null when it is not one.</summary>
    Task<string?> GetPageDatabaseIdAsync(string noteId, CancellationToken cancellationToken = default);

    /// <summary>Every database hosted by the note, in id order. Empty when there are none.</summary>
    Task<IReadOnlyList<DatabaseRecord>> ListByHostAsync(string hostNoteId, CancellationToken cancellationToken = default);

    /// <summary>
    /// Passes a database to <paramref name="change"/> and stores the result in the same transaction. Returns the
    /// stored record, or null when there is no such database. Nothing is written when <paramref name="change"/>
    /// returns null or an equal record. The id and the creation time cannot be changed.
    /// </summary>
    Task<DatabaseRecord?> UpdateAsync(string id, Func<DatabaseRecord, DatabaseRecord?> change, CancellationToken cancellationToken = default);

    /// <summary>
    /// Like <see cref="UpdateAsync"/>, and when <paramref name="change"/> returns a changed record it also
    /// passes every row of the database, whether or not the row's note is here or held, to
    /// <paramref name="changeValues"/> (when it is not null). A null from <paramref name="changeValues"/> keeps the row. Rows are
    /// stored in the same transaction as the record, and a row's <see cref="DatabaseRow.UpdatedAt"/> is
    /// left as it was. Cells are written as they come back: a ref or raw cell that <paramref name="changeValues"/>
    /// passes through is kept exactly. Returns null when there is no such database. Both callbacks run
    /// inside the write gate, so they must not call back into a store.
    /// </summary>
    Task<DatabaseRecord?> UpdateWithRowsAsync(
        string id,
        Func<DatabaseRecord, DatabaseRecord?> change,
        Func<DatabaseRow, IReadOnlyDictionary<string, CellValue>?>? changeValues,
        CancellationToken cancellationToken = default);

    /// <summary>
    /// Like <see cref="UpdateAsync"/> and also rewrites the cells of every row with
    /// <see cref="DatabaseRowsChange.ChangeValues"/> in the same transaction. The edit times of the rows do not
    /// change.
    /// </summary>
    Task<DatabaseRecord?> UpdateWithChangeAsync(
        string id,
        Func<DatabaseRecord, DatabaseRowsChange?> change,
        CancellationToken cancellationToken = default);

    /// <summary>
    /// Like <see cref="UpdateWithChangeAsync"/> for a change that depends on the cells. <paramref name="change"/>
    /// also gets every row in sort key order.
    /// </summary>
    Task<DatabaseRecord?> UpdateFromRowsAsync(
        string id,
        Func<DatabaseRecord, IReadOnlyList<DatabaseRow>, DatabaseRowsChange?> change,
        CancellationToken cancellationToken = default);

    /// <summary>
    /// Creates a database, optionally its host note and its first rows. <paramref name="newHostNote"/> becomes the
    /// host when it is given. Otherwise the host in the record must exist outside the trash. The store sets the times
    /// and the parent and folder of each row note. An empty cell is not stored. A <c>ref</c> or unreadable cell
    /// throws <see cref="ArgumentException"/>. The passed notes are changed even when the create is refused.
    /// </summary>
    Task<DatabaseResult<DatabaseCreated>> CreateAsync(
        DatabaseRecord database,
        Note? newHostNote,
        IReadOnlyList<NewRow> rows,
        IProgress<int>? progress = null,
        CancellationToken cancellationToken = default);

    /// <summary>
    /// Stores a database whose notes are already here. A package import does this. A database with the same id and
    /// host is replaced and keeps its creation time. It is refused when another note hosts it, when the host is
    /// missing or in the trash and when the host is inside the database. A row is left out and counted when its note
    /// is missing, is in the trash, is the host or above it or is a row of another database. Rows the caller does not
    /// name stay as they are.
    /// </summary>
    Task<DatabaseResult<DatabaseAttached>> AttachAsync(
        DatabaseRecord database,
        IReadOnlyList<AttachedRow> rows,
        CancellationToken cancellationToken = default);

    /// <summary>
    /// Adds rows after <paramref name="afterRowId"/> or before <paramref name="beforeRowId"/>. They go between the
    /// two when both are set and at the end when both are null. With <paramref name="viewId"/> that place is in the
    /// view alone and the rows go last in every other view. The notes and cells follow the rules of
    /// <see cref="CreateAsync"/>.
    /// </summary>
    Task<DatabaseResult<IReadOnlyList<DatabaseRow>>> CreateRowsAsync(
        string databaseId,
        IReadOnlyList<NewRow> rows,
        string? afterRowId,
        string? beforeRowId = null,
        string? viewId = null,
        IProgress<int>? progress = null,
        CancellationToken cancellationToken = default);

    /// <summary>
    /// Moves a row in one view. The neighbours work as in <see cref="CreateRowsAsync"/>. Its place in the other views
    /// and its edit time do not change.
    /// </summary>
    Task<DatabaseResult<RowPlaced>> PlaceRowAsync(
        string noteId,
        string viewId,
        string? afterRowId,
        string? beforeRowId,
        CancellationToken cancellationToken = default);

    /// <summary>
    /// Restores the key a row had in a view for an undo or a redo of <see cref="PlaceRowAsync"/>. A null key is a row
    /// with no place of its own there. Refused as <see cref="DatabaseFailureKind.RowMoved"/> when the key in the view
    /// is not <paramref name="expect"/>. Throws when <paramref name="set"/> is malformed.
    /// </summary>
    Task<DatabaseResult<RowPlaced>> RestoreRowPlaceAsync(
        string noteId,
        string viewId,
        string? expect,
        string? set,
        CancellationToken cancellationToken = default);

    /// <summary>The rows of a database by sort key and then note id. Leaves out a row whose note is in the trash or not on this device.</summary>
    Task<IReadOnlyList<DatabaseRow>> ListRowsAsync(string databaseId, CancellationToken cancellationToken = default);

    /// <summary>
    /// The first <paramref name="limit"/> rows in the order of the first view and the count of all of them. Leaves
    /// out the same rows as <see cref="ListRowsAsync"/>. Null when there is no such database.
    /// </summary>
    Task<FirstRows?> ListFirstRowsAsync(string databaseId, int limit, CancellationToken cancellationToken = default);

    /// <summary>
    /// The note ids of the rows of every database that is not live by <see cref="IsLiveAsync"/> and of the rows of
    /// any database inside such a row.
    /// </summary>
    Task<IReadOnlySet<string>> ListHiddenRowIdsAsync(CancellationToken cancellationToken = default);

    /// <summary>
    /// The rows of every database whose page is in the trash, directly or through the rows above it. Each maps to the
    /// id of the page in the trash.
    /// </summary>
    Task<IReadOnlyDictionary<string, string>> ListTrashedRowIdsAsync(CancellationToken cancellationToken = default);

    /// <summary>The ids among <paramref name="noteIds"/> that are rows of the database.</summary>
    Task<IReadOnlySet<string>> ListMemberRowIdsAsync(string databaseId, IReadOnlyCollection<string> noteIds, CancellationToken cancellationToken = default);

    /// <summary>The id of the database a note is a row of, or null when it is not a row.</summary>
    Task<string?> GetRowDatabaseIdAsync(string noteId, CancellationToken cancellationToken = default);

    /// <summary>
    /// Whether the database shows in a page: its host note is stored outside the trash and has its block. False when there is
    /// no such database.
    /// </summary>
    Task<bool> IsLiveAsync(string id, CancellationToken cancellationToken = default);

    /// <summary>The ids among <paramref name="ids"/> that are live by <see cref="IsLiveAsync"/>.</summary>
    Task<IReadOnlySet<string>> ListLiveAsync(IReadOnlyCollection<string> ids, CancellationToken cancellationToken = default);

    /// <summary>One row, or null when there is none.</summary>
    Task<DatabaseRow?> GetRowAsync(string noteId, CancellationToken cancellationToken = default);

    /// <summary>
    /// Passes a row to <paramref name="change"/> and stores the result in the same transaction. Returns the stored
    /// row, or null when there is no such row. Only a change of its cells counts as an edit. An empty cell clears its
    /// key. A stored <c>ref</c> or unreadable cell must stay as it is and a new one cannot be added. Otherwise this
    /// throws <see cref="ArgumentException"/>.
    /// </summary>
    Task<DatabaseRow?> UpdateRowAsync(string noteId, Func<DatabaseRow, DatabaseRow?> change, CancellationToken cancellationToken = default);

    /// <summary>
    /// Applies many cell, title and row changes of one database in one transaction. A batch with an item the database cannot
    /// take is refused whole. A guarded one skips the item and applies the rest. A row that is not in the database or is in the
    /// trash is skipped in both.
    /// </summary>
    Task<DatabaseResult<DatabaseBatchResult>> ApplyBatchAsync(string databaseId, DatabaseBatch batch, CancellationToken cancellationToken = default);

    /// <summary>
    /// Copies a database with its views, properties and rows into the note. The note has to hold the copy's block for
    /// it to be live. The copy is inline and has the title the source shows. Row notes are copied with their text. A
    /// database that one of them hosts is copied too. A row in the trash is left out. Returns the copy's id.
    /// </summary>
    Task<DatabaseResult<string>> CopyAsync(string id, string hostNoteId, CancellationToken cancellationToken = default);

    /// <summary>Copies a row to the place right after it in every view, with the databases its note hosts.</summary>
    Task<DatabaseResult<DatabaseRow>> CopyRowAsync(string databaseId, string noteId, CancellationToken cancellationToken = default);

    /// <summary>
    /// Copies a note with its text, tags and every database it hosts under a new title. The copy is not a favorite.
    /// Null when the note is missing or in the trash.
    /// </summary>
    Task<Note?> CopyNoteAsync(string noteId, string title, int order, CancellationToken cancellationToken = default);

    /// <summary>
    /// Gives a database whose block is gone from its note a page of its own so the trash can take that page. Returns
    /// the page's id. Returns null and writes nothing when there is no such database, when its note still has the
    /// block or when nothing was ever put in it.
    /// </summary>
    Task<string?> MoveToHolderAsync(string id, CancellationToken cancellationToken = default);

    /// <summary>The databases made before the time whose note no longer has their block, in id order.</summary>
    Task<IReadOnlyList<string>> ListDroppedAsync(DateTimeOffset createdBefore, CancellationToken cancellationToken = default);

    /// <summary>
    /// Brings <c>InHostBody</c> and the note fields copied to each row back in step with the stored notes. It writes
    /// only what differs and removes the places of rows and views that are gone. A failure is logged and the next
    /// start tries again. Only cancellation is thrown.
    /// </summary>
    Task RepairAsync(CancellationToken cancellationToken = default);
}

/// <summary>
/// A record change and how to rewrite the cells of each row with it. A null record changes nothing. A null from
/// <paramref name="ChangeValues"/> keeps the row. A cell it passes on unchanged is kept exactly as stored.
/// </summary>
public sealed record DatabaseRowsChange(
    DatabaseRecord? Record,
    Func<DatabaseRow, IReadOnlyDictionary<string, CellValue>?>? ChangeValues)
{
    /// <summary>The view to give another view's row order, or null.</summary>
    public ViewOrderCopy? Order { get; init; }
}

/// <summary>
/// A committed database write. A null id means it may have touched any database. A null origin means the writer is
/// unknown.
/// </summary>
public sealed record DatabaseCommit(string? DatabaseId, string? Origin);
