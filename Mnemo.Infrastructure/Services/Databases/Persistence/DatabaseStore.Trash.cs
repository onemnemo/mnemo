using Mnemo.Core.Models;
using Mnemo.Infrastructure.Common;
using Mnemo.Infrastructure.Services.Databases.Model;
using Mnemo.Infrastructure.Services.Notes.Persistence;
using Mnemo.Infrastructure.Storage;

namespace Mnemo.Infrastructure.Services.Databases.Persistence;

public sealed partial class DatabaseStore
{
    /// <inheritdoc />
    public async Task<string?> MoveToHolderAsync(string id, CancellationToken cancellationToken = default)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(id);
        await InitializeAsync(cancellationToken).ConfigureAwait(false);

        var holderId = await _notes.WriteSharedAsync(async write =>
        {
            var ct = write.CancellationToken;
            if (await ReadDatabaseAsync(write.Connection, write.Transaction, id, ct).ConfigureAwait(false) is not { } stored
                || !await WasDroppedAsync(write, id).ConfigureAwait(false)
                || await IsBlankAsync(write, stored.Record).ConfigureAwait(false))
            {
                return null;
            }

            // The flag can be wrong when an earlier repair failed. The page would then lose a database it still
            // shows.
            var host = await write.GetNoteAsync(stored.Record.HostNoteId).ConfigureAwait(false);
            if (DatabaseNoteParticipant.DatabaseIdsIn(host?.Blocks).Contains(id))
                return null;

            var title = stored.Record.Placement == DatabaseNames.PlacementPage ? host?.Title : stored.Record.Title;
            var holder = DatabaseHolder.New(id, title ?? string.Empty, host?.FolderId, host?.Order ?? 0);
            var created = await write.CreateNotesAsync([holder]).ConfigureAwait(false);

            // Creating the page makes it the host. If that failed the page would show a database it does not hold.
            var moved = await ReadDatabaseAsync(write.Connection, write.Transaction, id, ct).ConfigureAwait(false);
            if (!created.IsSuccess || moved?.Record.HostNoteId != holder.NoteId)
                throw new InvalidOperationException($"Database {id} could not be moved to a page of its own. {created.ErrorMessage}");
            return holder.NoteId;
        }, cancellationToken).ConfigureAwait(false);
        if (holderId is not null)
            RaiseCommitted(id);
        return holderId;
    }

    /// <inheritdoc />
    public async Task<bool> RemoveBlankAsync(string id, DateTimeOffset unchangedSince, CancellationToken cancellationToken = default)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(id);
        await InitializeAsync(cancellationToken).ConfigureAwait(false);

        var removed = await _notes.WriteSharedAsync(async write =>
        {
            var ct = write.CancellationToken;
            if (await ReadDatabaseAsync(write.Connection, write.Transaction, id, ct).ConfigureAwait(false) is not { } stored
                || !await WasDroppedAsync(write, id).ConfigureAwait(false)
                || await write.GetHeadAsync(stored.Record.HostNoteId).ConfigureAwait(false) is not { } host
                || DatabaseSqlMap.NoteTime(host.ModifiedAt) >= unchangedSince
                || !await IsBlankAsync(write, stored.Record).ConfigureAwait(false)
                || await HasPagesInRowsAsync(write, id).ConfigureAwait(false))
            {
                return false;
            }

            var indexed = await DatabaseHostSearch.ReadIndexAsync(write.Connection, write.Transaction, ct).ConfigureAwait(false);
            if ((await DatabaseHostSearch.FindCandidatesAsync(write.Connection, write.Transaction, indexed, id, ct).ConfigureAwait(false)).Count > 0)
                return false;

            // A row the trash holds stays there as an ordinary note like on a database purge.
            var held = await write.ReadHeldNoteIdsAsync().ConfigureAwait(false);
            var rows = await ReadRowValuesAsync(write, id).ConfigureAwait(false);
            await write.DestroyNotesAsync([.. rows.Select(row => row.Row.NoteId).Where(noteId => !held.Contains(noteId))]).ConfigureAwait(false);
            await new DatabaseNoteParticipant().OnNotesDestroyedAsync(write.Connection, write.Transaction, [], [], [id], ct).ConfigureAwait(false);
            return true;
        }, cancellationToken).ConfigureAwait(false);
        if (removed)
            RaiseCommitted(id);
        return removed;
    }

    /// <summary>
    /// Whether a row note hosts a database or has a page under it. Neither shows in the row. Both would be lost or
    /// left without a parent.
    /// </summary>
    private static async Task<bool> HasPagesInRowsAsync(NoteCommitStore.SharedWrite write, string databaseId)
    {
        return Convert.ToInt64(await SqliteCommands.ScalarAsync(
            write.Connection,
            write.Transaction,
            """
            WITH row_notes(Id) AS (SELECT NoteId FROM DatabaseRows WHERE DatabaseId = $id)
            SELECT EXISTS (SELECT 1 FROM Databases WHERE HostNoteId IN row_notes)
                OR EXISTS (SELECT 1 FROM Storage WHERE Key LIKE 'note\_%' ESCAPE '\'
                           AND CASE WHEN json_valid(Value) THEN json_extract(Value, '$.ParentNoteId') END IN row_notes)
            """,
            write.CancellationToken,
            ("$id", databaseId)).ConfigureAwait(false)) != 0;
    }

    /// <inheritdoc />
    public async Task<IReadOnlyList<string>> ListDroppedAsync(DateTimeOffset createdBefore, CancellationToken cancellationToken = default)
    {
        await InitializeAsync(cancellationToken).ConfigureAwait(false);
        return await _notes.ReadSharedAsync(async (conn, ct) =>
        {
            const string sql =
                """
                SELECT d.Id FROM Databases d
                WHERE d.InHostBody = 0 AND d.CreatedAt < $before
                  AND EXISTS (SELECT 1 FROM Storage s WHERE s.Key = 'note_' || d.HostNoteId)
                ORDER BY d.Id
                """;
            return (IReadOnlyList<string>)await SqliteCommands.ListAsync(conn, null, sql, reader => reader.GetString(0), ct, ("$before", SqlTime.Write(createdBefore))).ConfigureAwait(false);
        }, cancellationToken).ConfigureAwait(false);
    }

    private static async Task<bool> WasDroppedAsync(NoteCommitStore.SharedWrite write, string databaseId)
    {
        return Convert.ToInt64(await SqliteCommands.ScalarAsync(
            write.Connection,
            write.Transaction,
            "SELECT InHostBody = 0 FROM Databases WHERE Id = $id",
            write.CancellationToken,
            ("$id", databaseId)).ConfigureAwait(false)) != 0;
    }

    /// <summary>
    /// Whether nothing was ever put in the database. That means no title, one view, no property but Name and rows
    /// without title, cells, text, emoji, cover or tags. The web asks before a delete by a similar rule in
    /// <c>titleOfLoss</c>. That rule ignores the title and extra views because those go to the trash.
    /// </summary>
    private static async Task<bool> IsBlankAsync(NoteCommitStore.SharedWrite write, DatabaseRecord record)
    {
        if (record.Title.Trim().Length > 0 || record.Views.Count > 1 || record.Extra is { Count: > 0 })
            return false;
        if (record.Properties.Any(property => property.Item is not { } known || (known.Deleted != true && known.Type != DatabaseNames.PropertyTypes.Title)))
            return false;

        var rows = await ReadRowValuesAsync(write, record.Id).ConfigureAwait(false);
        if (rows.Any(row => row.Row.Title.Trim().Length > 0 || row.Row.Values.Count > 0))
            return false;

        foreach (var row in rows)
        {
            if (await write.GetNoteAsync(row.Row.NoteId).ConfigureAwait(false) is { } note && HoldsAnything(note))
                return false;
        }

        return true;
    }

    private static bool HoldsAnything(Note note) =>
        !string.IsNullOrEmpty(note.Emoji)
        || !string.IsNullOrEmpty(note.Cover)
        || note.Tags is { Count: > 0 }
        || !NoteSummary.IsEmptyBody(note.Content, note.Blocks);
}
