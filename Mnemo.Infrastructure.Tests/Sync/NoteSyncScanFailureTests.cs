using Microsoft.Data.Sqlite;
using System.Text.Json;
using Mnemo.Core.Models;
using Mnemo.Core.Models.Trash;
using Mnemo.Core.Services;
using Mnemo.Infrastructure.Services.Sync.Adapters;
using Mnemo.Infrastructure.Tests.Notes;
using Xunit;

namespace Mnemo.Infrastructure.Tests.Sync;

/// <summary>
/// A note scan that cannot read the store must fail because a note it leaves out is sent as deleted.
/// </summary>
public sealed class NoteSyncScanFailureTests
{
    /// <summary>Fails every read of the chosen keys the way the store does when it cannot answer.</summary>
    private sealed class FailingStorage : IStorageProvider
    {
        private readonly IStorageProvider _inner;

        public FailingStorage(IStorageProvider inner) => _inner = inner;

        public HashSet<string> FailKeys { get; } = new(StringComparer.Ordinal);

        public Task<Result> SaveAsync<T>(string key, T data) => _inner.SaveAsync(key, data);

        public Task<Result<T?>> LoadAsync<T>(string key) =>
            FailKeys.Contains(key)
                ? Task.FromResult(Result<T?>.Failure($"Failed to load data for key: {key}", new InvalidOperationException("database is locked")))
                : _inner.LoadAsync<T>(key);

        public Task<Result> DeleteAsync(string key) => _inner.DeleteAsync(key);

        public Task<Result<bool>> ReplaceAsync(string key, JsonElement? value, Func<JsonElement?, bool> unchanged) => _inner.ReplaceAsync(key, value, unchanged);
    }

    private sealed class NoTrash : ITrashService
    {
        public IReadOnlyCollection<string> RegisteredKinds => throw new NotSupportedException();
        public Task<TrashAction> DeleteAsync(IReadOnlyCollection<TrashDeleteRequest> items, CancellationToken cancellationToken = default) => throw new NotSupportedException();
        public Task<TrashPage> ListAsync(TrashListQuery query, CancellationToken cancellationToken = default) => throw new NotSupportedException();
        public Task<int> CountAsync(CancellationToken cancellationToken = default) => throw new NotSupportedException();
        public Task<IReadOnlyDictionary<string, int>> CountByKindAsync(CancellationToken cancellationToken = default) => throw new NotSupportedException();
        public Task<IReadOnlyList<TrashRestoreResult>> RestoreAsync(IReadOnlyCollection<string> entryIds, TrashRestoreTarget? target = null, CancellationToken cancellationToken = default) => throw new NotSupportedException();
        public Task<IReadOnlyList<TrashRestoreResult>> RestoreBatchAsync(string batchId, CancellationToken cancellationToken = default) => throw new NotSupportedException();
        public Task<TrashPurgeResult> PurgeAsync(string entryId, CancellationToken cancellationToken = default) => throw new NotSupportedException();
        public Task<TrashEmptyResult> EmptyAsync(CancellationToken cancellationToken = default) => throw new NotSupportedException();
        public Task<int> SweepExpiredAsync(CancellationToken cancellationToken = default) => throw new NotSupportedException();
        public Task ReconcileAsync(CancellationToken cancellationToken = default) => throw new NotSupportedException();
    }

    private static Note NoteOf(string id) => new()
    {
        NoteId = id,
        Title = id,
        CreatedAt = new DateTime(2026, 1, 1, 0, 0, 0, DateTimeKind.Utc),
        Blocks = [new Block { Id = "b1", Type = BlockType.Text, Spans = { InlineSpan.Plain("text") } }],
    };

    private static async Task<(NoteSidMigrationHarness Harness, FailingStorage Storage, NoteSyncAdapter Adapter)> SetUpAsync(bool blockRows = false)
    {
        var h = await NoteSidMigrationHarness.CreateAsync(blockRows);
        await h.Notes.SaveNoteAsync(NoteOf("n1"));
        await h.Notes.SaveNoteAsync(NoteOf("n2"));
        var storage = new FailingStorage(h.Storage);
        return (h, storage, new NoteSyncAdapter(h.Notes, h.Folders, new NoTrash(), storage, h.Store, h.Store));
    }

    private static async Task AssertStoreFailureAsync(Func<Task> scan)
    {
        var ex = await Assert.ThrowsAsync<InvalidOperationException>(scan);
        Assert.Equal("database is locked", ex.InnerException?.Message);
    }

    [Fact]
    public async Task An_index_the_store_cannot_read_fails_the_scan_instead_of_reading_as_no_notes()
    {
        var (h, storage, adapter) = await SetUpAsync();
        await using var _ = h;
        Assert.Equal(2, (await adapter.ScanAsync(default)).Count);

        storage.FailKeys.Add("notes_index");

        await AssertStoreFailureAsync(() => adapter.ScanAsync(default));
        await AssertStoreFailureAsync(() => adapter.ScanAsync(new HashSet<string> { "n1" }, default));
    }

    [Theory]
    [InlineData("[")]
    [InlineData("null")]
    public async Task A_damaged_index_fails_the_scan_instead_of_reading_as_no_notes(string damage)
    {
        var (h, _, adapter) = await SetUpAsync();
        await using var __ = h;
        await DamageAsync(h, $"UPDATE Storage SET Value = '{damage}' WHERE Key = 'notes_index';");

        await Assert.ThrowsAsync<InvalidOperationException>(() => adapter.ScanAsync(default));
        await Assert.ThrowsAsync<InvalidOperationException>(() => adapter.ScanAsync(new HashSet<string> { "n1" }, default));
    }

    private static async Task DamageAsync(NoteSidMigrationHarness h, string sql)
    {
        await using var connection = new SqliteConnection($"Data Source={h.DatabasePath};Pooling=False");
        await connection.OpenAsync();
        await using var cmd = connection.CreateCommand();
        cmd.CommandText = sql;
        Assert.Equal(1, await cmd.ExecuteNonQueryAsync());
    }

    [Theory]
    [InlineData(false, "UPDATE Storage SET Value = '{\"noteId\":' WHERE Key = 'note_n2';")]
    [InlineData(true, "UPDATE Storage SET Value = '{\"noteId\":' WHERE Key = 'note_n2';")]
    [InlineData(true, "DELETE FROM NoteBlocks WHERE NoteId = 'n2';")]
    [InlineData(true, "DELETE FROM NoteBlockOrder WHERE NoteId = 'n2';")]
    [InlineData(true, "UPDATE NoteBlockOrder SET Sids = '[' WHERE NoteId = 'n2';")]
    [InlineData(true, "UPDATE NoteBlockOrder SET Sids = '[]' WHERE NoteId = 'n2';")]
    [InlineData(true, "UPDATE NoteBlockOrder SET Sids = 'null' WHERE NoteId = 'n2';")]
    [InlineData(false, "UPDATE Storage SET Value = 'null' WHERE Key = 'note_n2';")]
    [InlineData(true, "UPDATE Storage SET Value = 'null' WHERE Key = 'note_n2';")]
    public async Task A_note_the_store_cannot_read_fails_the_scan_instead_of_reading_as_deleted(bool blockRows, string damage)
    {
        var (h, _, adapter) = await SetUpAsync(blockRows);
        await using var __ = h;
        Assert.Equal(2, (await adapter.ScanAsync(default)).Count);

        await DamageAsync(h, damage);

        var full = await Assert.ThrowsAsync<InvalidOperationException>(() => adapter.ScanAsync(default));
        Assert.NotNull(full.InnerException);
        var partial = await Assert.ThrowsAsync<InvalidOperationException>(() => adapter.ScanAsync(new HashSet<string> { "n2" }, default));
        Assert.NotNull(partial.InnerException);
    }

    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task A_note_listed_in_the_index_but_not_stored_still_reads_as_gone(bool blockRows)
    {
        var (h, _, adapter) = await SetUpAsync(blockRows);
        await using var __ = h;
        await h.Storage.DeleteAsync("note_n2");

        var scanned = await adapter.ScanAsync(default);

        Assert.Equal("n1", Assert.Single(scanned).Id);
    }
}
