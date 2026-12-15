using Mnemo.Infrastructure.Services.Databases.Model;
using Mnemo.Infrastructure.Services.Notes.Persistence;

namespace Mnemo.Infrastructure.Services.Databases.Persistence;

/// <summary>A stored row as a package carries it, to be attached to a note that is already here.</summary>
public sealed record AttachedRow(string NoteId, string SortKey, IReadOnlyDictionary<string, CellValue> Values, DateTimeOffset UpdatedAt)
{
    public IReadOnlyDictionary<string, System.Text.Json.JsonElement>? Extra { get; init; }
}

/// <summary>
/// The result of attaching a database. Holds the stored record and how many rows were attached or left out.
/// </summary>
public sealed record DatabaseAttached(DatabaseRecord Database, int Attached, int Skipped);

public sealed partial class DatabaseStore
{
    /// <summary>How far up the host's parents a cycle is looked for. Deeper nesting is not made by the app.</summary>
    private const int MaxHostDepth = 256;

    /// <inheritdoc />
    public async Task<DatabaseResult<DatabaseAttached>> AttachAsync(
        DatabaseRecord database,
        IReadOnlyList<AttachedRow> rows,
        CancellationToken cancellationToken = default)
    {
        ArgumentNullException.ThrowIfNull(database);
        ArgumentNullException.ThrowIfNull(rows);
        ArgumentException.ThrowIfNullOrWhiteSpace(database.Id);
        await InitializeAsync(cancellationToken).ConfigureAwait(false);

        var wrote = false;
        var result = await _notes.WriteSharedAsync(async write =>
        {
            var ct = write.CancellationToken;
            var existing = await ReadDatabaseAsync(write.Connection, write.Transaction, database.Id, ct).ConfigureAwait(false);
            if (existing is not null && existing.Record.HostNoteId != database.HostNoteId)
                return DatabaseResult<DatabaseAttached>.Fail(DatabaseFailureKind.IdTaken, $"Database {database.Id} belongs to another note.");

            var host = await write.GetNoteAsync(database.HostNoteId).ConfigureAwait(false);
            if (host is null || await write.IsNoteHeldAsync(host.NoteId).ConfigureAwait(false))
                return DatabaseResult<DatabaseAttached>.Fail(DatabaseFailureKind.HostUnavailable, $"Host note {database.HostNoteId} is not available.");
            var above = await HostChainAsync(write, host).ConfigureAwait(false);
            if (await ChainInsideAsync(write, above, database.Id).ConfigureAwait(false))
                return DatabaseResult<DatabaseAttached>.Fail(DatabaseFailureKind.Other, $"Host note {host.NoteId} is inside database {database.Id}.");

            var now = _time.GetUtcNow();
            var record = existing is null
                ? database
                : database with { CreatedAt = existing.Record.CreatedAt, UpdatedAt = now };
            await using (var cmd = write.Connection.CreateCommand())
            {
                cmd.Transaction = write.Transaction;
                cmd.CommandText = DatabaseSqlMap.UpsertDatabaseSql;
                DatabaseSqlMap.BindDatabase(
                    cmd,
                    record,
                    DatabaseSchemaCodec.EncodeProperties(record.Properties),
                    DatabaseSchemaCodec.EncodeViews(record.Views),
                    DatabaseSchemaCodec.EncodeExtra(record.Extra),
                    record.UpdatedAt);
                await cmd.ExecuteNonQueryAsync(ct).ConfigureAwait(false);
            }

            await RecomputeInHostBodyAsync(write, record.Id, record.HostNoteId).ConfigureAwait(false);

            var held = await write.ReadHeldNoteIdsAsync().ConfigureAwait(false);
            var attached = 0;
            var skipped = 0;
            var places = new List<(string NoteId, string? ParentNoteId, string? FolderId)>();
            string? last = null;
            await using (var upsert = write.Connection.CreateCommand())
            {
                upsert.Transaction = write.Transaction;
                upsert.CommandText = DatabaseSqlMap.UpsertRowSql;
                foreach (var row in rows)
                {
                    ct.ThrowIfCancellationRequested();
                    var note = await write.GetNoteAsync(row.NoteId).ConfigureAwait(false);
                    var other = await ReadRowAsync(write.Connection, write.Transaction, row.NoteId, ct).ConfigureAwait(false);
                    // The host and the notes above it cannot be its rows. Any other note that the package names as a
                    // row is one wherever it was moved since. It goes back under the host and into its folder.
                    if (note is null
                        || above.Contains(note.NoteId)
                        || held.Contains(note.NoteId)
                        || (other is not null && other.Row.DatabaseId != record.Id))
                    {
                        skipped++;
                        continue;
                    }

                    places.Add((note.NoteId, host.NoteId, host.FolderId));

                    // A key from another version is kept as it came. Only a malformed one is replaced by a key after
                    // the last good one.
                    var key = SortKeys.IsValid(row.SortKey) ? row.SortKey : SortKeys.Between(last, null);
                    last = key;
                    var stored = new DatabaseRow(note.NoteId, record.Id, key, row.Values, row.UpdatedAt)
                    {
                        Extra = row.Extra,
                        Title = note.Title,
                        Emoji = note.Emoji,
                        CreatedAt = DatabaseSqlMap.NoteTime(note.CreatedAt),
                        ModifiedAt = DatabaseSqlMap.NoteTime(note.ModifiedAt),
                    };
                    // Cells are written as they came, also the ones this version does not write.
                    DatabaseSqlMap.BindRow(upsert, stored, CellValueCodec.EncodeValues(stored.Values), DatabaseSchemaCodec.EncodeExtra(stored.Extra), row.UpdatedAt);
                    await upsert.ExecuteNonQueryAsync(ct).ConfigureAwait(false);
                    attached++;
                }
            }

            await write.PlaceNotesAsync(places).ConfigureAwait(false);
            wrote = true;
            return DatabaseResult<DatabaseAttached>.Success(new DatabaseAttached(record, attached, skipped));
        }, cancellationToken).ConfigureAwait(false);
        if (wrote)
            RaiseCommitted(database.Id);
        return result;
    }

    /// <summary>The ids of the host and the notes above it.</summary>
    private static async Task<IReadOnlySet<string>> HostChainAsync(NoteCommitStore.SharedWrite write, Mnemo.Core.Models.Note host)
    {
        var chain = new HashSet<string>(StringComparer.Ordinal);
        var current = host;
        for (var depth = 0; current is not null && depth < MaxHostDepth && chain.Add(current.NoteId); depth++)
            current = current.ParentNoteId is { } parent ? await write.GetNoteAsync(parent).ConfigureAwait(false) : null;
        return chain;
    }

    /// <summary>
    /// Whether a note in the chain is a row of the database. That would put the database inside itself.
    /// </summary>
    private static async Task<bool> ChainInsideAsync(NoteCommitStore.SharedWrite write, IReadOnlySet<string> chain, string databaseId)
    {
        foreach (var noteId in chain)
        {
            var row = await ReadRowAsync(write.Connection, write.Transaction, noteId, write.CancellationToken).ConfigureAwait(false);
            if (row?.Row.DatabaseId == databaseId)
                return true;
        }

        return false;
    }
}
