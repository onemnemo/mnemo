using Mnemo.Core.Models;
using Mnemo.Infrastructure.Services.Databases.Model;

namespace Mnemo.Infrastructure.Services.Databases.Persistence;

/// <summary>
/// Storage for databases and their rows. Every write goes through the note store's gate and
/// transaction, so a database, its notes and the note index commit together or not at all.
/// </summary>
public interface IDatabaseStore
{
    /// <summary>
    /// Creates the tables and brings them to the current version. Safe to call again and from several
    /// places at once. Throws when the file cannot be opened, and a later call tries again.
    /// </summary>
    Task InitializeAsync(CancellationToken cancellationToken = default);

    /// <summary>
    /// Raised after a write of this store commits and changed something, with the database it changed and
    /// the origin of the writer when they are known. Not raised for a no-op, a refused write or a rollback, nor for the bookkeeping
    /// a note save does for databases. A handler that throws is logged and never fails the write.
    /// </summary>
    event EventHandler<DatabaseCommit>? Committed;

    /// <summary>The database with this id, or null when there is none.</summary>
    Task<DatabaseRecord?> GetAsync(string id, CancellationToken cancellationToken = default);

    /// <summary>Every database, in id order. Empty when there are none.</summary>
    Task<IReadOnlyList<DatabaseRecord>> ListAsync(CancellationToken cancellationToken = default);

    /// <summary>
    /// Whether any database exists, from one read. It does not initialize this store: a file with no
    /// database table has none, and any other failure throws for the caller to decide on.
    /// </summary>
    Task<bool> AnyExistAsync(CancellationToken cancellationToken = default);

    /// <summary>
    /// Every note that is a database row, mapped to the id of its database, from one read. Whether the
    /// database is live, or the note is held, is not looked at. It does not initialize the store, so a
    /// store that failed to start throws here and the caller decides what to do.
    /// </summary>
    Task<IReadOnlyDictionary<string, string>> ListRowDatabaseIdsAsync(CancellationToken cancellationToken = default);

    /// <summary>
    /// Every note that is the page of a database, mapped to the id of that database, from one read. The
    /// oldest one counts when a page holds several. Like <see cref="ListRowDatabaseIdsAsync"/> it does not
    /// initialize the store.
    /// </summary>
    Task<IReadOnlyDictionary<string, string>> ListPageDatabaseIdsAsync(CancellationToken cancellationToken = default);

    /// <summary>The id of the database a note is the page of, or null when it is not one.</summary>
    Task<string?> GetPageDatabaseIdAsync(string noteId, CancellationToken cancellationToken = default);

    /// <summary>Every database hosted by the note, in id order. Empty when there are none.</summary>
    Task<IReadOnlyList<DatabaseRecord>> ListByHostAsync(string hostNoteId, CancellationToken cancellationToken = default);

    /// <summary>
    /// Reads a database, passes it to <paramref name="change"/> and stores what comes back, in one
    /// transaction. Returns the stored record, which is the current one when <paramref name="change"/>
    /// returns null or changes nothing, and null when there is no such database. A change stamps
    /// <see cref="DatabaseRecord.UpdatedAt"/>; the id and creation time cannot be changed. The callback
    /// runs inside the write gate, so it must not call back into a store.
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
    /// Like <see cref="UpdateWithRowsAsync"/>, with the cell rewrite decided together with the record. When
    /// the record changed, <see cref="DatabaseRowsChange.Order"/> also gives a view the row order of another in
    /// the same transaction.
    /// </summary>
    Task<DatabaseRecord?> UpdateWithChangeAsync(
        string id,
        Func<DatabaseRecord, DatabaseRowsChange?> change,
        CancellationToken cancellationToken = default);

    /// <summary>
    /// Like <see cref="UpdateWithRowsAsync"/>, but <paramref name="change"/> also sees every row of the
    /// database, in sort key order and whether or not the row's note is here or held, so a change to the
    /// record can depend on the cells. The returned <see cref="DatabaseRowsChange"/> holds the changed
    /// record and, optionally, the per-row cell rewrite; a null result or a null record changes nothing.
    /// Row edit times stay as they were. Both parts run inside the write gate, so they must not call
    /// back into a store. Returns null when there is no such database.
    /// </summary>
    Task<DatabaseRecord?> UpdateFromRowsAsync(
        string id,
        Func<DatabaseRecord, IReadOnlyList<DatabaseRow>, DatabaseRowsChange?> change,
        CancellationToken cancellationToken = default);

    /// <summary>
    /// Creates a database, optionally its host note, and its first rows in one transaction. With
    /// <paramref name="newHostNote"/> the database is hosted by that note and
    /// <see cref="DatabaseRecord.HostNoteId"/> is set to its id; without one the host must exist and
    /// not be held by the trash. Fails, with nothing written and a kind on the result, when the database
    /// id is taken, the host is missing or held, a note id is taken, held or repeated, or a note id
    /// already has a row. The store stamps the database's times and sets each row note's parent and folder from the host.
    /// A cell that holds nothing is not stored. A <c>ref</c> or raw cell throws
    /// <see cref="ArgumentException"/> before anything is written. The passed <see cref="Note"/>
    /// objects are changed (parent, folder, sid, version, times) even when the create is refused or
    /// rolled back.
    /// </summary>
    Task<DatabaseResult<DatabaseCreated>> CreateAsync(
        DatabaseRecord database,
        Note? newHostNote,
        IReadOnlyList<NewRow> rows,
        IProgress<int>? progress = null,
        CancellationToken cancellationToken = default);

    /// <summary>
    /// Stores a database that arrives with its notes, as a package import does, in one transaction. The
    /// host and the row notes must already be stored. A database with this id is replaced in place when
    /// it has the same host, keeping its creation time, and refused when another note hosts it. A new
    /// one keeps the times it carries. Each row is attached with its cells, ref and raw cells included, its
    /// sort key and its places in the views, which replace those it had. It takes its title and times from
    /// its note. Its note goes under the host and into the host's folder, keeping its edit time. A row is
    /// left out, and counted, when its note is missing, held, the host or above it, or a row of another
    /// database. Rows of the database that are not named are left as they are. Refused, with nothing
    /// written, when the host is missing or held or when the host is inside the database.
    /// </summary>
    Task<DatabaseResult<DatabaseAttached>> AttachAsync(
        DatabaseRecord database,
        IReadOnlyList<AttachedRow> rows,
        CancellationToken cancellationToken = default);

    /// <summary>
    /// Adds rows to a database. With <paramref name="afterRowId"/> they go right after that row, with
    /// <paramref name="beforeRowId"/> right before that row, with both between the two (which are refused
    /// unless the first sorts before the second), and with neither at the end. With <paramref name="viewId"/>
    /// that place is in the view alone, and the rows go to the end of every other view. An unknown view is
    /// refused. Each row note becomes a child of the database's host, in the host's folder. Fails, with nothing written and a kind on the
    /// result, when the database is missing, the host is missing or held, a neighbour is not in this
    /// database or the neighbours are out of order, a note id is taken, held or repeated, or a note id
    /// already has a row. Cancelling rolls everything back. A cell that holds nothing is not stored. A
    /// <c>ref</c> or raw cell throws <see cref="ArgumentException"/> before anything is written. The
    /// passed <see cref="Note"/> objects are changed (parent, folder, sid, version, times) even when the
    /// create is refused or rolled back.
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
    /// Moves a row in one view, with the neighbour rules of <see cref="CreateRowsAsync"/> except that the
    /// row never counts as its own neighbour, and leaves its place in every other view alone. Writes one
    /// entry and no row, so <see cref="DatabaseRow.UpdatedAt"/> stays. Fails, with nothing written, when the row or the view is missing, a neighbour is not in the
    /// row's database, the neighbours are out of order in that view or the row is named as its own neighbour.
    /// </summary>
    Task<DatabaseResult<RowPlaced>> PlaceRowAsync(
        string noteId,
        string viewId,
        string? afterRowId,
        string? beforeRowId,
        CancellationToken cancellationToken = default);

    /// <summary>
    /// Puts back the key a row had in a view, for an undo or a redo of <see cref="PlaceRowAsync"/>. Either key
    /// may be null, for a row with no place of its own there. Refused as <see cref="DatabaseFailureKind.RowMoved"/>
    /// when the row's key in the view is not <paramref name="expect"/>. Throws when <paramref name="set"/> is malformed.
    /// </summary>
    Task<DatabaseResult<RowPlaced>> RestoreRowPlaceAsync(
        string noteId,
        string viewId,
        string? expect,
        string? set,
        CancellationToken cancellationToken = default);

    /// <summary>
    /// The rows of a database in sort key order, ties by note id, which is the order of a view no row was
    /// placed in. Each row carries its places in <see cref="DatabaseRow.Orders"/>. Leaves out a row whose
    /// note is not on this device and a row whose note the trash holds.
    /// </summary>
    Task<IReadOnlyList<DatabaseRow>> ListRowsAsync(string databaseId, CancellationToken cancellationToken = default);

    /// <summary>
    /// The first <paramref name="limit"/> rows of a database in the order of its first view, with the count of all
    /// of them, from one read. Leaves out the same rows as <see cref="ListRowsAsync"/>. Null when there is no such database.
    /// </summary>
    Task<FirstRows?> ListFirstRowsAsync(string databaseId, int limit, CancellationToken cancellationToken = default);

    /// <summary>The note ids of the rows whose database is not live, by the rule of <see cref="IsLiveAsync"/>, and of the rows of any database inside such a row. A row of a database that does not exist is not among them.</summary>
    Task<IReadOnlySet<string>> ListHiddenRowIdsAsync(CancellationToken cancellationToken = default);

    /// <summary>
    /// The rows of every database whose page is in the trash, directly or through the rows above it, each with the
    /// id of the page in the trash.
    /// </summary>
    Task<IReadOnlyDictionary<string, string>> ListTrashedRowIdsAsync(CancellationToken cancellationToken = default);

    /// <summary>
    /// The ids among <paramref name="noteIds"/> that are rows of the database, from one read. A row is
    /// counted whether or not its note is here or held.
    /// </summary>
    Task<IReadOnlySet<string>> ListMemberRowIdsAsync(string databaseId, IReadOnlyCollection<string> noteIds, CancellationToken cancellationToken = default);

    /// <summary>The id of the database a note is a row of, or null when it is not a row. It does not check whether the note is here or held.</summary>
    Task<string?> GetRowDatabaseIdAsync(string noteId, CancellationToken cancellationToken = default);

    /// <summary>
    /// Whether the database is live: its block is in its host note's stored body, the host is stored,
    /// and the trash is not holding the host. False for a database that does not exist.
    /// </summary>
    Task<bool> IsLiveAsync(string id, CancellationToken cancellationToken = default);

    /// <summary>The ids among <paramref name="ids"/> that are live, by the same rule as <see cref="IsLiveAsync"/>. The trash is read once.</summary>
    Task<IReadOnlySet<string>> ListLiveAsync(IReadOnlyCollection<string> ids, CancellationToken cancellationToken = default);

    /// <summary>
    /// One row, or null when there is none. It does not check whether the note is here or held, because
    /// values may arrive for a row before its note does.
    /// </summary>
    Task<DatabaseRow?> GetRowAsync(string noteId, CancellationToken cancellationToken = default);

    /// <summary>
    /// Reads a row, passes it to <paramref name="change"/> and stores what comes back, in one
    /// transaction. Returns the stored row, the current one when <paramref name="change"/> returns null
    /// or changes nothing, and null when there is no such row. <see cref="DatabaseRow.UpdatedAt"/> is
    /// stamped only when the values change, so reordering a row does not count as an edit. The note id
    /// and database id cannot be changed. Does not check whether the note is held. A proposed cell that
    /// holds nothing clears its key, unless it equals the stored cell. A stored <c>ref</c> or raw cell
    /// must stay present and unchanged, and a new one cannot be added: otherwise the change is refused
    /// with an <see cref="ArgumentException"/> naming the property id. The callback runs inside the write gate, so it must not call back into a store.
    /// </summary>
    Task<DatabaseRow?> UpdateRowAsync(string noteId, Func<DatabaseRow, DatabaseRow?> change, CancellationToken cancellationToken = default);

    /// <summary>
    /// Applies many cell, title and row changes of one database in one transaction and raises
    /// <see cref="Committed"/> once. Cell writes touch only the cells column and the edit time of rows
    /// whose cells changed. An unguarded batch is refused whole, with nothing written, when it names an
    /// unknown or read-only property, a cell of the wrong kind, an option that is not in the property's
    /// list or a status name with no option. A guarded batch skips each such item and applies the rest.
    /// A row that is not in the database, or whose note the trash holds, is skipped in both modes. The
    /// result lists what each changed cell and title held before and what was skipped.
    /// </summary>
    Task<DatabaseResult<DatabaseBatchResult>> ApplyBatchAsync(string databaseId, DatabaseBatch batch, CancellationToken cancellationToken = default);

    /// <summary>
    /// Copies a database with its views, properties and rows into the note, which has to hold the copy's block
    /// for it to be live. The copy is inline and has the title the source shows. Row notes are copied with their
    /// text, and a database one of them hosts is copied too. A row in the trash is left out. Answers the copy's id.
    /// </summary>
    Task<DatabaseResult<string>> CopyAsync(string id, string hostNoteId, CancellationToken cancellationToken = default);

    /// <summary>
    /// Copies a row to the place right after it in every view, with the databases its note hosts. It does not
    /// check whether the row's note is held.
    /// </summary>
    Task<DatabaseResult<DatabaseRow>> CopyRowAsync(string databaseId, string noteId, CancellationToken cancellationToken = default);

    /// <summary>
    /// Copies a note with its text and tags, and every database it hosts, under a new title. The copy is not a
    /// favourite. Null when the note is missing or in the trash.
    /// </summary>
    Task<Note?> CopyNoteAsync(string noteId, string title, int order, CancellationToken cancellationToken = default);

    /// <summary>
    /// Gives a database whose block is gone from its note a page of its own, so the trash can take that page.
    /// Answers the page's id. Null, with nothing written, when there is no such database, when its note still
    /// has the block, or when nothing was ever put in it.
    /// </summary>
    Task<string?> MoveToHolderAsync(string id, CancellationToken cancellationToken = default);

    /// <summary>The databases made before the time whose note no longer has their block, in id order.</summary>
    Task<IReadOnlyList<string>> ListDroppedAsync(DateTimeOffset createdBefore, CancellationToken cancellationToken = default);

    /// <summary>
    /// Brings <c>InHostBody</c> and every row's projection back in step with the stored notes, in batches
    /// of 500, writing only what differs. A database whose host is gone is left as it is. When it finishes
    /// the repair flag is cleared. It also removes the places of rows and views that are gone. A failure is
    /// logged and ends the pass, to be tried again at the next start; only cancellation is thrown.
    /// </summary>
    Task RepairAsync(CancellationToken cancellationToken = default);
}

/// <summary>A record change, and how to rewrite each row's cells with it.</summary>
public sealed record DatabaseRowsChange(
    DatabaseRecord? Record,
    Func<DatabaseRow, IReadOnlyDictionary<string, CellValue>?>? ChangeValues)
{
    /// <summary>The view to give another view's row order, or null.</summary>
    public ViewOrderCopy? Order { get; init; }
}

/// <summary>A committed database write. The id is null when it may have touched any database, the origin when the writer is unknown.</summary>
public sealed record DatabaseCommit(string? DatabaseId, string? Origin);
