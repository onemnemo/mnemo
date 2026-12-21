using System.Text.Json;
using Mnemo.Core.Models;
using Mnemo.Infrastructure.Services.Databases.Model;
using Mnemo.Infrastructure.Services.Notes.Persistence;

namespace Mnemo.Infrastructure.Services.Databases.Persistence;

public sealed partial class DatabaseStore
{
    /// <inheritdoc />
    public async Task<DatabaseResult<string>> CopyAsync(string id, string hostNoteId, CancellationToken cancellationToken = default)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(id);
        ArgumentException.ThrowIfNullOrWhiteSpace(hostNoteId);
        await InitializeAsync(cancellationToken).ConfigureAwait(false);

        var copies = new Copies();
        var result = await _notes.WriteSharedAsync(async write =>
        {
            var ct = write.CancellationToken;
            if (await ReadDatabaseAsync(write.Connection, write.Transaction, id, ct).ConfigureAwait(false) is not { } source)
                return DatabaseResult<string>.Fail(DatabaseFailureKind.DatabaseMissing, $"Database {id} was not found.");

            var host = await write.GetNoteAsync(hostNoteId).ConfigureAwait(false);
            if (host is null || await write.IsNoteHeldAsync(hostNoteId).ConfigureAwait(false))
                return DatabaseResult<string>.Fail(DatabaseFailureKind.HostUnavailable, $"Host note {hostNoteId} is not available.");

            var title = source.Record.Title;
            if (source.Record.Placement == DatabaseNames.PlacementPage)
                title = (await write.GetNoteAsync(source.Record.HostNoteId).ConfigureAwait(false))?.Title ?? string.Empty;
            await PlanCopyAsync(write, copies, source.Record with { Placement = DatabaseNames.PlacementInline, Title = title }, host).ConfigureAwait(false);
            await WriteCopiesAsync(write, copies).ConfigureAwait(false);
            return DatabaseResult<string>.Success(copies.NewIds[id]);
        }, cancellationToken).ConfigureAwait(false);
        if (result.IsSuccess)
            RaiseCopied(copies);
        return result;
    }

    /// <inheritdoc />
    public async Task<DatabaseResult<DatabaseRow>> CopyRowAsync(string databaseId, string noteId, CancellationToken cancellationToken = default)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(databaseId);
        ArgumentException.ThrowIfNullOrWhiteSpace(noteId);
        await InitializeAsync(cancellationToken).ConfigureAwait(false);

        var copies = new Copies();
        var result = await _notes.WriteSharedAsync(async write =>
        {
            var ct = write.CancellationToken;
            if (await ReadDatabaseAsync(write.Connection, write.Transaction, databaseId, ct).ConfigureAwait(false) is not { } database)
                return DatabaseResult<DatabaseRow>.Fail(DatabaseFailureKind.DatabaseMissing, $"Database {databaseId} was not found.");
            var host = await write.GetNoteAsync(database.Record.HostNoteId).ConfigureAwait(false);
            if (host is null || await write.IsNoteHeldAsync(host.NoteId).ConfigureAwait(false))
                return DatabaseResult<DatabaseRow>.Fail(DatabaseFailureKind.HostUnavailable, $"Host note {database.Record.HostNoteId} is not available.");
            if (await ReadRowAsync(write.Connection, write.Transaction, noteId, ct).ConfigureAwait(false) is not { } source
                || source.Row.DatabaseId != databaseId
                || await write.GetNoteAsync(noteId).ConfigureAwait(false) is not { } note)
            {
                return DatabaseResult<DatabaseRow>.Fail(DatabaseFailureKind.RowMissing, $"Row {noteId} was not found.");
            }

            var row = await PlanRowAsync(write, copies, source.Row, note, host).ConfigureAwait(false);
            await WriteCopiesAsync(write, copies).ConfigureAwait(false);
            var keyed = await RightAfterAsync(write, source.Row, row).ConfigureAwait(false);
            var made = await InsertKeyedRowsAsync(write, databaseId, [keyed], _time.GetUtcNow()).ConfigureAwait(false);
            return DatabaseResult<DatabaseRow>.Success(made[0]);
        }, cancellationToken).ConfigureAwait(false);
        if (result.IsSuccess)
        {
            RaiseCopied(copies);
            RaiseCommitted(databaseId);
        }

        return result;
    }

    /// <inheritdoc />
    public async Task<Note?> CopyNoteAsync(string noteId, string title, int order, CancellationToken cancellationToken = default)
    {
        ArgumentException.ThrowIfNullOrWhiteSpace(noteId);
        await InitializeAsync(cancellationToken).ConfigureAwait(false);

        var copies = new Copies();
        var copy = await _notes.WriteSharedAsync(async write =>
        {
            if (await write.GetNoteAsync(noteId).ConfigureAwait(false) is not { } source || await write.IsNoteHeldAsync(noteId).ConfigureAwait(false))
                return null;

            var note = CloneOf(source);
            note.Title = title;
            note.Order = order;
            copies.Notes.Add(note);
            await PlanHostedAsync(write, copies, noteId, note).ConfigureAwait(false);
            await WriteCopiesAsync(write, copies).ConfigureAwait(false);
            return note;
        }, cancellationToken).ConfigureAwait(false);
        if (copy is not null)
            RaiseCopied(copies);
        return copy;
    }

    /// <summary>
    /// The keys that put a row right after another in every view. An entry is only needed where the other row has
    /// one. In any other view both are placed by their sort keys.
    /// </summary>
    private static async Task<KeyedRow> RightAfterAsync(NoteCommitStore.SharedWrite write, DatabaseRow source, NewRow row)
    {
        var orders = new Dictionary<string, string>(StringComparer.Ordinal);
        foreach (var (viewId, key) in source.Orders)
            orders[viewId] = await AfterAsync(key).ConfigureAwait(false);
        return new KeyedRow(row, await AfterAsync(source.SortKey).ConfigureAwait(false), orders);

        async Task<string> AfterAsync(string key) =>
            SortKeys.Between(key, await NextKeyAsync(write, source.DatabaseId, key).ConfigureAwait(false));
    }

    /// <summary>What a copy will write, gathered first so that blocks can be pointed at the new databases.</summary>
    private sealed class Copies
    {
        public List<Note> Notes { get; } = [];

        public List<(DatabaseRecord Record, List<KeyedRow> Rows)> Databases { get; } = [];

        /// <summary>The copy's id by the id of the database it was made from.</summary>
        public Dictionary<string, string> NewIds { get; } = new(StringComparer.Ordinal);
    }

    /// <summary>Plans a copy with the keys of the source. They hold the order of every view between them.</summary>
    private static async Task PlanCopyAsync(NoteCommitStore.SharedWrite write, Copies copies, DatabaseRecord source, Note host)
    {
        var id = Guid.NewGuid().ToString();
        var rows = new List<KeyedRow>();
        copies.NewIds[source.Id] = id;
        copies.Databases.Add((source with { Id = id, HostNoteId = host.NoteId }, rows));

        var views = ViewIds(source);
        var held = await write.ReadHeldNoteIdsAsync().ConfigureAwait(false);
        foreach (var stored in await ReadRowValuesAsync(write, source.Id).ConfigureAwait(false))
        {
            write.CancellationToken.ThrowIfCancellationRequested();
            if (held.Contains(stored.Row.NoteId) || await write.GetNoteAsync(stored.Row.NoteId).ConfigureAwait(false) is not { } note)
                continue;
            var row = await PlanRowAsync(write, copies, stored.Row, note, host).ConfigureAwait(false);
            rows.Add(new KeyedRow(row, stored.Row.SortKey, stored.Row.OrdersIn(views)));
        }
    }

    /// <summary>
    /// The copy has no <c>ref</c> cells and no unreadable cells because this version cannot write them.
    /// </summary>
    private static async Task<NewRow> PlanRowAsync(NoteCommitStore.SharedWrite write, Copies copies, DatabaseRow source, Note note, Note host)
    {
        var copy = CloneOf(note);
        copy.ParentNoteId = host.NoteId;
        copy.FolderId = host.FolderId;
        copies.Notes.Add(copy);
        await PlanHostedAsync(write, copies, source.NoteId, copy).ConfigureAwait(false);
        return new NewRow(copy, source.Values
            .Where(pair => pair.Value is not (RefCell or RawCell))
            .ToDictionary(pair => pair.Key, pair => pair.Value, StringComparer.Ordinal));
    }

    /// <summary>Plans a copy of each database the source note hosts. A block of a database that lives in another note keeps pointing at it.</summary>
    private static async Task PlanHostedAsync(NoteCommitStore.SharedWrite write, Copies copies, string sourceNoteId, Note copy)
    {
        foreach (var id in DatabaseNoteParticipant.DatabaseIdsIn(copy.Blocks))
        {
            if (!copies.NewIds.ContainsKey(id)
                && await ReadDatabaseAsync(write.Connection, write.Transaction, id, write.CancellationToken).ConfigureAwait(false) is { } hosted
                && hosted.Record.HostNoteId == sourceNoteId)
            {
                await PlanCopyAsync(write, copies, hosted.Record, copy).ConfigureAwait(false);
            }
        }
    }

    private async Task WriteCopiesAsync(NoteCommitStore.SharedWrite write, Copies copies)
    {
        foreach (var note in copies.Notes)
            PointAt(note.Blocks, copies.NewIds);

        var created = await write.CreateNotesAsync(copies.Notes).ConfigureAwait(false);
        if (!created.IsSuccess)
            throw new InvalidOperationException(created.ErrorMessage ?? "The copied notes could not be created.");

        var now = _time.GetUtcNow();
        foreach (var (record, rows) in copies.Databases)
        {
            await UpsertDatabaseAsync(write, record with { CreatedAt = now, UpdatedAt = now }).ConfigureAwait(false);
            await InsertKeyedRowsAsync(write, record.Id, rows, now).ConfigureAwait(false);
        }
    }

    private static void PointAt(IReadOnlyList<Block>? blocks, Dictionary<string, string> newIds)
    {
        foreach (var block in blocks ?? [])
        {
            if (block.Payload is DatabasePayload payload && newIds.TryGetValue(payload.DatabaseId, out var id))
                block.Payload = payload with { DatabaseId = id };
            PointAt(block.Children, newIds);
        }
    }

    private static Note CloneOf(Note source)
    {
        var copy = JsonSerializer.Deserialize<Note>(JsonSerializer.Serialize(source))!;
        copy.NoteId = Guid.NewGuid().ToString();
        copy.Sid = string.Empty;
        copy.Ver = 0;
        copy.IsFavorite = false;
        copy.CreatedAt = default;
        return copy;
    }

    private void RaiseCopied(Copies copies)
    {
        foreach (var (record, _) in copies.Databases)
            RaiseCommitted(record.Id);
    }
}
