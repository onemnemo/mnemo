using System;
using System.IO;
using System.Threading.Tasks;
using Microsoft.Data.Sqlite;
using Mnemo.Infrastructure.Services.Notes.Persistence;
using Mnemo.Infrastructure.Services.Library;
using Mnemo.Infrastructure.Services.Mindmap;
using Mnemo.Infrastructure.Services.Mindmap.Persistence;
using Mnemo.Infrastructure.Tests.Widgets;

namespace Mnemo.Infrastructure.Tests.Mindmap;

internal sealed class MindmapTestHarness : IAsyncDisposable
{
    private readonly string _dbPath;

    public MindmapStore Store { get; }

    public LibraryStore LibraryStore { get; }

    public LibraryFolderTrashSource FolderTrash { get; }

    public MindmapDocumentService Service { get; }

    public string DatabasePath => _dbPath;

    public Task DeleteFolderAsync(string id) =>
        LibraryStore.WriteAsync(async (conn, tx, ct) => await LibraryFolderSql.DeleteAsync(conn, tx, id, ct));

    public async Task DamageAsync(string sql, string mapId)
    {
        await using var connection = new SqliteConnection($"Data Source={_dbPath}");
        await connection.OpenAsync();
        await using var command = connection.CreateCommand();
        command.CommandText = sql;
        command.Parameters.AddWithValue("$id", mapId);
        await command.ExecuteNonQueryAsync();
    }

    public MindmapTestHarness(MindmapShortIdGenerator? idGenerator = null, Mnemo.Sync.ISyncChangeHints? hints = null)
    {
        _dbPath = Path.Combine(Path.GetTempPath(), $"mnemo_mm_{Guid.NewGuid():N}.db");
        Store = new MindmapStore(new TestLogger(), _dbPath, hints: hints);
        Service = new MindmapDocumentService(Store, new TestLogger(), idGenerator);
        LibraryStore = new LibraryStore(new TestLogger(), _dbPath);
        FolderTrash = new LibraryFolderTrashSource(LibraryStore, new NoteCommitStore(new TestLogger(), _dbPath));
    }

    public async ValueTask DisposeAsync()
    {
        await LibraryStore.DisposeAsync();
        await Store.DisposeAsync();
        foreach (var suffix in new[] { "", "-wal", "-shm" })
        {
            try { File.Delete(_dbPath + suffix); }
            catch { /* best effort */ }
        }
    }
}
