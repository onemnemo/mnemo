using System.Globalization;
using Microsoft.Data.Sqlite;
using Mnemo.Core.Models.Inbox;
using Mnemo.Core.Services;

namespace Mnemo.Infrastructure.Services.Inbox;

/// <summary>The inbox over <see cref="InboxStore"/>. Times are stored as round-trip UTC text, which sorts as text.</summary>
public sealed class InboxService : IInboxService
{
    private const string Columns = "Id, Kind, Title, Detail, Action, ActionArg, CreatedAt, ReadAt, ArchivedAt";

    private readonly InboxStore _store;
    private readonly TimeProvider _time;

    private readonly object _purgeGate = new();
    private Task? _purged;

    public InboxService(InboxStore store, TimeProvider? time = null)
    {
        _store = store;
        _time = time ?? TimeProvider.System;
    }

    public event Action? Changed;

    public async Task<IReadOnlyList<InboxItem>> ListAsync(InboxView view, CancellationToken cancellationToken = default)
    {
        await EnsurePurgedAsync().ConfigureAwait(false);

        var (where, order) = view switch
        {
            InboxView.Unread => ("ArchivedAt IS NULL AND ReadAt IS NULL", "CreatedAt DESC"),
            InboxView.Archived => ("ArchivedAt IS NOT NULL", "ArchivedAt DESC"),
            _ => ("ArchivedAt IS NULL", "CreatedAt DESC"),
        };

        return await _store.ReadAsync(async (connection, ct) =>
        {
            await using var cmd = connection.CreateCommand();
            cmd.CommandText = $"SELECT {Columns} FROM InboxItems WHERE {where} ORDER BY {order}, Id";
            var items = new List<InboxItem>();
            await using var reader = await cmd.ExecuteReaderAsync(ct).ConfigureAwait(false);
            while (await reader.ReadAsync(ct).ConfigureAwait(false))
                items.Add(Read(reader));
            return (IReadOnlyList<InboxItem>)items;
        }, cancellationToken).ConfigureAwait(false);
    }

    public async Task<InboxItem> AddAsync(InboxItemDraft draft, CancellationToken cancellationToken = default)
    {
        var item = NewItem(draft);
        await _store.WriteAsync(
            (connection, tx, ct) => InsertAsync(connection, tx, item, ct), cancellationToken).ConfigureAwait(false);

        Changed?.Invoke();
        return item;
    }

    public async Task<(InboxItem Item, bool Added)> AddUnlessUnreadAsync(InboxItemDraft draft, CancellationToken cancellationToken = default)
    {
        var item = NewItem(draft);
        var (stored, added) = await _store.WriteAsync(async (connection, tx, ct) =>
        {
            await using var find = connection.CreateCommand();
            find.Transaction = tx;
            find.CommandText = $"SELECT {Columns} FROM InboxItems WHERE Kind = $kind AND Title = $title AND ReadAt IS NULL AND ArchivedAt IS NULL ORDER BY CreatedAt DESC LIMIT 1";
            find.Parameters.AddWithValue("$kind", item.Kind);
            find.Parameters.AddWithValue("$title", item.Title);
            await using (var reader = await find.ExecuteReaderAsync(ct).ConfigureAwait(false))
            {
                if (await reader.ReadAsync(ct).ConfigureAwait(false))
                    return (Read(reader), false);
            }

            await InsertAsync(connection, tx, item, ct).ConfigureAwait(false);
            return (item, true);
        }, cancellationToken).ConfigureAwait(false);

        if (added)
            Changed?.Invoke();
        return (stored, added);
    }

    private InboxItem NewItem(InboxItemDraft draft) => new(
        Guid.NewGuid().ToString("N"),
        draft.Kind,
        draft.Title,
        draft.Detail,
        draft.Action,
        draft.ActionArg,
        _time.GetUtcNow(),
        null,
        null);

    private static async Task<int> InsertAsync(SqliteConnection connection, SqliteTransaction tx, InboxItem item, CancellationToken ct)
    {
        await using var cmd = connection.CreateCommand();
        cmd.Transaction = tx;
        cmd.CommandText = $"INSERT INTO InboxItems ({Columns}) VALUES ($id, $kind, $title, $detail, $action, $arg, $created, NULL, NULL)";
        cmd.Parameters.AddWithValue("$id", item.Id);
        cmd.Parameters.AddWithValue("$kind", item.Kind);
        cmd.Parameters.AddWithValue("$title", item.Title);
        cmd.Parameters.AddWithValue("$detail", (object?)item.Detail ?? DBNull.Value);
        cmd.Parameters.AddWithValue("$action", (object?)item.Action ?? DBNull.Value);
        cmd.Parameters.AddWithValue("$arg", (object?)item.ActionArg ?? DBNull.Value);
        cmd.Parameters.AddWithValue("$created", Text(item.CreatedAt));
        return await cmd.ExecuteNonQueryAsync(ct).ConfigureAwait(false);
    }

    public async Task<bool> MarkReadAsync(string id, CancellationToken cancellationToken = default)
    {
        var changed = await ExecuteAsync(
            "UPDATE InboxItems SET ReadAt = $now WHERE Id = $id AND ReadAt IS NULL",
            cancellationToken,
            ("$id", id)).ConfigureAwait(false);
        return changed > 0 || await ExistsAsync(id, cancellationToken).ConfigureAwait(false);
    }

    public async Task<bool> ArchiveAsync(string id, CancellationToken cancellationToken = default)
    {
        var changed = await ExecuteAsync(
            "UPDATE InboxItems SET ReadAt = COALESCE(ReadAt, $now), ArchivedAt = $now WHERE Id = $id AND ArchivedAt IS NULL",
            cancellationToken,
            ("$id", id)).ConfigureAwait(false);
        return changed > 0 || await ExistsAsync(id, cancellationToken).ConfigureAwait(false);
    }

    private Task<bool> ExistsAsync(string id, CancellationToken cancellationToken) =>
        _store.ReadAsync(async (connection, ct) =>
        {
            await using var cmd = connection.CreateCommand();
            cmd.CommandText = "SELECT 1 FROM InboxItems WHERE Id = $id";
            cmd.Parameters.AddWithValue("$id", id);
            return await cmd.ExecuteScalarAsync(ct).ConfigureAwait(false) is not null;
        }, cancellationToken);

    public Task<int> MarkAllReadAsync(CancellationToken cancellationToken = default) =>
        ExecuteAsync(
            "UPDATE InboxItems SET ReadAt = $now WHERE ReadAt IS NULL AND ArchivedAt IS NULL",
            cancellationToken);

    public Task<int> ArchiveReadAsync(CancellationToken cancellationToken = default) =>
        ExecuteAsync(
            "UPDATE InboxItems SET ArchivedAt = $now WHERE ReadAt IS NOT NULL AND ArchivedAt IS NULL",
            cancellationToken);

    public Task<int> ResolveKindAsync(string kind, CancellationToken cancellationToken = default) =>
        ExecuteAsync(
            "UPDATE InboxItems SET ReadAt = COALESCE(ReadAt, $now), ArchivedAt = $now WHERE Kind = $kind AND ArchivedAt IS NULL",
            cancellationToken,
            ("$kind", kind));

    /// <summary>Expired archived rows go once, the first time the inbox is used, not on every read. A failed purge is tried again on the next read.</summary>
    private Task EnsurePurgedAsync()
    {
        lock (_purgeGate)
        {
            if (_purged is { IsFaulted: true })
                _purged = null;
            return _purged ??= PurgeAsync();
        }
    }

    private async Task PurgeAsync()
    {
        var cutoff = Text(_time.GetUtcNow().AddDays(-InboxSchema.ArchiveRetentionDays));
        await _store.WriteAsync(async (connection, tx, ct) =>
        {
            await using var cmd = connection.CreateCommand();
            cmd.Transaction = tx;
            cmd.CommandText = "DELETE FROM InboxItems WHERE ArchivedAt IS NOT NULL AND ArchivedAt < $cutoff";
            cmd.Parameters.AddWithValue("$cutoff", cutoff);
            return await cmd.ExecuteNonQueryAsync(ct).ConfigureAwait(false);
        }, CancellationToken.None).ConfigureAwait(false);
    }

    private async Task<int> ExecuteAsync(string sql, CancellationToken cancellationToken, params (string Name, object Value)[] parameters)
    {
        var now = Text(_time.GetUtcNow());
        var changed = await _store.WriteAsync(async (connection, tx, ct) =>
        {
            await using var cmd = connection.CreateCommand();
            cmd.Transaction = tx;
            cmd.CommandText = sql;
            cmd.Parameters.AddWithValue("$now", now);
            foreach (var (name, value) in parameters)
                cmd.Parameters.AddWithValue(name, value);
            return await cmd.ExecuteNonQueryAsync(ct).ConfigureAwait(false);
        }, cancellationToken).ConfigureAwait(false);

        if (changed > 0)
            Changed?.Invoke();
        return changed;
    }

    private static string Text(DateTimeOffset value) => value.UtcDateTime.ToString("O", CultureInfo.InvariantCulture);

    private static DateTimeOffset Parse(string text) =>
        DateTimeOffset.Parse(text, CultureInfo.InvariantCulture, DateTimeStyles.AssumeUniversal);

    private static InboxItem Read(SqliteDataReader reader) => new(
        reader.GetString(0),
        reader.GetString(1),
        reader.GetString(2),
        reader.IsDBNull(3) ? null : reader.GetString(3),
        reader.IsDBNull(4) ? null : reader.GetString(4),
        reader.IsDBNull(5) ? null : reader.GetString(5),
        Parse(reader.GetString(6)),
        reader.IsDBNull(7) ? null : Parse(reader.GetString(7)),
        reader.IsDBNull(8) ? null : Parse(reader.GetString(8)));
}
