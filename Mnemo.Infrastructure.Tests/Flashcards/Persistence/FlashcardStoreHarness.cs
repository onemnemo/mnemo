using System;
using System.Collections.Generic;
using System.IO;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using Mnemo.Core.Models.Flashcards;
using Mnemo.Core.Models.Trash;
using Mnemo.Infrastructure.Services.Notes.Persistence;
using Mnemo.Infrastructure.Services.Flashcards;
using Mnemo.Infrastructure.Services.Flashcards.Generation;
using Mnemo.Infrastructure.Services.Flashcards.Persistence;
using Mnemo.Infrastructure.Services.Flashcards.Trash;
using Mnemo.Infrastructure.Services.Library;
using Mnemo.Infrastructure.Services.Trash;
using Mnemo.Infrastructure.Tests.Widgets;

namespace Mnemo.Infrastructure.Tests.Flashcards.Persistence;

internal sealed class FlashcardStoreHarness : IAsyncDisposable
{
    private readonly string _dbPath;
    private readonly TrashDatabase _trashDatabase;

    public string DatabasePath => _dbPath;

    public FlashcardStore Store { get; }

    public LibraryStore LibraryStore { get; }

    public LibraryFolderTrashSource LibraryFolders { get; }
    public FolderRepository Folders { get; } = new();
    public PresetRepository Presets { get; } = new();
    public DeckRepository Decks { get; } = new();
    public CardRepository Cards { get; } = new();
    public CardTypeRepository CardTypes { get; } = new();
    public FactRepository Facts { get; } = new();
    public ScheduleRepository Schedules { get; } = new();
    public ReviewRepository Reviews { get; } = new();
    public TestAttemptRepository TestAttempts { get; } = new();
    public DailyStatsRepository DailyStats { get; } = new();

    public TestTimeProvider Time { get; }
    public FlashcardClock Clock { get; }

    public FlashcardCardMaterializer Materializer { get; }

    public TrashService Trash { get; }

    public FlashcardFactService FactService { get; }

    public FlashcardStoreHarness(DateTimeOffset? now = null, TimeZoneInfo? zone = null, Mnemo.Sync.ISyncChangeHints? hints = null)
    {
        Time = new TestTimeProvider(now ?? DateTimeOffset.UtcNow, zone);
        Clock = new FlashcardClock(Time);
        _dbPath = Path.Combine(Path.GetTempPath(), $"mnemo_fc_{Guid.NewGuid():N}.db");
        var logger = new TestLogger();
        Store = new FlashcardStore(logger, _dbPath, Time, hints);
        LibraryStore = new LibraryStore(logger, _dbPath);
        LibraryFolders = new LibraryFolderTrashSource(LibraryStore, new NoteCommitStore(logger, _dbPath), logger);
        Materializer = new FlashcardCardMaterializer(Cards, Schedules, Facts);

        _trashDatabase = new TrashDatabase(logger, _dbPath);
        Trash = new TrashService(
            new TrashStore(_trashDatabase),
            new TrashSourceRegistry([
                LibraryFolders,
                new FlashcardDeckTrashSource(Store, logger),
                new FlashcardFactTrashSource(Store, logger),
                new FlashcardCardTrashSource(Store, logger),
            ]),
            logger,
            time: Time);

        FactService = new FlashcardFactService(Store, Facts, CardTypes, Cards, Materializer, Clock, Trash);
    }

    public async Task<IReadOnlyList<TrashEntry>> HeldAsync()
    {
        var page = await Trash.ListAsync(new TrashListQuery(Limit: 200));
        return [.. page.Entries.Select(listing => listing.Entry)];
    }

    public async Task<string> SeedDeckAsync(string deckId = "deck-1", string presetId = FlashcardPreset.StandardPresetId)
    {
        var now = DateTimeOffset.UtcNow;
        await Store.WriteAsync(async (conn, tx, ct) =>
        {
            await Presets.UpsertAsync(conn, tx, FlashcardPreset.CreateStandard(now) with { Id = presetId }, ct);
            await Decks.UpsertAsync(conn, tx, new FlashcardDeckHeader(
                deckId, null, presetId, "Deck", null, Array.Empty<string>(), 0, null, null, now, now), ct);
        });
        return deckId;
    }

    public Task AddCardAsync(Flashcard card, FlashcardSchedule schedule, CancellationToken ct = default) =>
        Store.WriteAsync(async (conn, tx, token) =>
        {
            await Cards.InsertAsync(conn, tx, card, token);
            await Schedules.UpsertAsync(conn, tx, schedule, token);
        }, ct);

    public static Flashcard Card(string id, string deckId, string front, string back,
        FlashcardCardState state = FlashcardCardState.Active, FlashcardType type = FlashcardType.Classic) =>
        new(id, deckId, type, front, back, Array.Empty<string>(), state, false,
            Array.Empty<FlashcardAttachment>(), null, null, null, DateTimeOffset.UtcNow, DateTimeOffset.UtcNow);

    public async ValueTask DisposeAsync()
    {
        Trash.Dispose();
        await _trashDatabase.DisposeAsync();
        await LibraryStore.DisposeAsync();
        await Store.DisposeAsync();
        SqliteTestPools.ClearPoolFor(_dbPath);
        foreach (var suffix in new[] { "", "-wal", "-shm" })
        {
            try { File.Delete(_dbPath + suffix); }
            catch { /* best effort */ }
        }
    }
}
