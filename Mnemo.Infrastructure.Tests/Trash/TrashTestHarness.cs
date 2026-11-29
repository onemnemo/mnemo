using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Threading.Tasks;
using Mnemo.Core.Models.Trash;
using Mnemo.Infrastructure.Services.Trash;
using Mnemo.Infrastructure.Tests.Flashcards;
using Mnemo.Infrastructure.Tests.Widgets;

namespace Mnemo.Infrastructure.Tests.Trash;

internal sealed class TrashTestHarness : IAsyncDisposable
{
    public const string NoteKind = "note";

    public const string DeckKind = "deck";

    private readonly string _dbPath;

    public TrashTestHarness(DateTimeOffset? now = null)
    {
        Time = new TestTimeProvider(now ?? DateTimeOffset.UtcNow);
        _dbPath = Path.Combine(Path.GetTempPath(), $"mnemo_trash_{Guid.NewGuid():N}.db");
        Database = new TrashDatabase(new TestLogger(), _dbPath);
        Store = new TrashStore(Database);
        CleanupStore = new AssetCleanupStore(Database);
        Notes = new FakeTrashSource(NoteKind);
        Decks = new FakeTrashSource(DeckKind);
        Maintenance = new RecordingTrashMaintenance();
        Service = new TrashService(
            Store,
            new TrashSourceRegistry([Notes, Decks]),
            new TestLogger(),
            Maintenance,
            Time);
    }

    public TestTimeProvider Time { get; }

    public TrashDatabase Database { get; }

    public TrashStore Store { get; }

    public AssetCleanupStore CleanupStore { get; }

    public FakeTrashSource Notes { get; }

    public FakeTrashSource Decks { get; }

    public RecordingTrashMaintenance Maintenance { get; }

    public TrashService Service { get; }

    public Task<TrashAction> DeleteNoteAsync(string itemId) =>
        Service.DeleteAsync([new TrashDeleteRequest(NoteKind, itemId)]);

    public async Task<IReadOnlyList<TrashEntry>> HeldAsync()
    {
        var page = await Service.ListAsync(new TrashListQuery(Limit: 100));
        return page.Entries.Select(e => e.Entry).ToList();
    }

    public Task<TrashEntry?> RowAsync(string entryId) => Store.GetAsync(entryId);

    public async ValueTask DisposeAsync()
    {
        Service.Dispose();
        await Database.DisposeAsync();
        foreach (var suffix in new[] { "", "-wal", "-shm" })
        {
            try
            {
                File.Delete(_dbPath + suffix);
            }
            catch
            {
            }
        }
    }
}
