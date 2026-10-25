using System.Globalization;
using System.Text.Json.Nodes;
using Mnemo.Core.Models.Flashcards;
using Mnemo.Core.Services.Sync;
using Mnemo.Infrastructure.Services.Flashcards;
using Mnemo.Infrastructure.Services.Sync.Adapters.Flashcards;
using Mnemo.Infrastructure.Services.Sync.Crypto;
using Mnemo.Infrastructure.Services.Sync.Engine;
using Mnemo.Infrastructure.Services.Sync.Merge;
using Mnemo.Infrastructure.Services.Sync.State;
using Mnemo.Infrastructure.Tests.Flashcards.Persistence;

namespace Mnemo.Infrastructure.Tests.Sync;

/// <summary>A real flashcard store on a temp database with the flashcard adapters over it.</summary>
internal sealed class FlashcardSyncHarness : IAsyncDisposable
{
    public static readonly DateTimeOffset Now = new(2026, 10, 24, 12, 0, 0, TimeSpan.Zero);

    public FlashcardSyncHarness(ISyncChangeHints? hints = null)
    {
        Fc = new FlashcardStoreHarness(Now, hints: hints);
        Adapters = FlashcardSyncAdapters.Create(Fc.Store, Fc.Trash).ToDictionary(a => a.Kind, StringComparer.Ordinal);
    }

    public FlashcardStoreHarness Fc { get; }

    public Dictionary<string, ISyncEntityAdapter> Adapters { get; }

    public ISyncEntityAdapter this[string kind] => Adapters[kind];

    public FlashcardStudyService Study() =>
        new(Fc.Store, Fc.Decks, Fc.Schedules, Fc.Presets, Fc.Reviews, Fc.DailyStats, Fc.Cards, Fc.Facts, new FsrsScheduler(Fc.Clock), Fc.Clock);

    public async Task<Dictionary<string, string>> ScanAsync(string kind) =>
        (await this[kind].ScanAsync(default)).ToDictionary(e => e.Id, e => e.Body, StringComparer.Ordinal);

    public async Task<string?> BodyAsync(string kind, string id) => (await ScanAsync(kind)).GetValueOrDefault(id);

    public Task ExecAsync(string sql, params (string Name, object? Value)[] args) =>
        Fc.Store.WriteAsync(async (conn, tx, ct) =>
        {
            await using var cmd = conn.CreateCommand();
            cmd.Transaction = tx;
            cmd.CommandText = sql;
            foreach (var (name, value) in args)
                cmd.Parameters.AddWithValue(name, value ?? DBNull.Value);
            await cmd.ExecuteNonQueryAsync(ct);
        });

    public Task<object?> ScalarAsync(string sql, params (string Name, object? Value)[] args) =>
        Fc.Store.ReadAsync(async (conn, ct) =>
        {
            await using var cmd = conn.CreateCommand();
            cmd.CommandText = sql;
            foreach (var (name, value) in args)
                cmd.Parameters.AddWithValue(name, value ?? DBNull.Value);
            var result = await cmd.ExecuteScalarAsync(ct);
            return result is DBNull ? null : result;
        });

    public async Task<long> CountAsync(string sql, params (string Name, object? Value)[] args) =>
        Convert.ToInt64(await ScalarAsync(sql, args), CultureInfo.InvariantCulture);

    /// <summary>A preset, a deck, a fact and a card made from it, with a new card's schedule.</summary>
    public async Task SeedAsync(string deckId = "deck-1", string factId = "fact-1", string cardId = "card-1")
    {
        await Fc.SeedDeckAsync(deckId);
        await SeedFactAsync(factId, deckId);
        await SeedCardAsync(cardId, deckId, factId, "front");
    }

    public Task SeedFactAsync(string factId, string deckId) =>
        ExecAsync("""
            INSERT INTO FlashcardFacts (Id, DeckId, TypeId, ValuesJson, MediaJson, TagsJson, IsFlagged, CreatedAt, UpdatedAt)
            VALUES ($id, $deck, 'basic', '{"front":"Q","back":"A"}', '{}', '[]', 0, $now, $now);
            """, ("$id", factId), ("$deck", deckId), ("$now", Ts(Now)));

    public async Task SeedCardAsync(string cardId, string deckId, string? factId, string? layout)
    {
        await Fc.AddCardAsync(
            FlashcardStoreHarness.Card(cardId, deckId, "Q", "A") with { CreatedAt = Now, UpdatedAt = Now },
            new FlashcardSchedule(cardId, Now, null, null, 0, 0, FlashcardFsrsState.New, 0, null));
        if (factId is not null)
            await ExecAsync("UPDATE FlashcardCards SET FactId = $fact, LayoutKey = $layout WHERE Id = $id;", ("$fact", factId), ("$layout", layout), ("$id", cardId));
    }

    /// <summary>Records one Good answer on the card through the study service, the way a session does.</summary>
    public async Task<long> ReviewAsync(string cardId, string deckId, DateTimeOffset at, string? paramsId = "params-1")
    {
        var entry = new FlashcardReviewEntry(
            new FlashcardSchedule(cardId, at.AddDays(3), 6, 5, 1, 0, FlashcardFsrsState.Review, 0, at),
            new FlashcardReviewLog(FlashcardReviewLog.Unassigned, cardId, deckId, "s1", FlashcardReviewGrade.Good, at,
                0, 3, 6, 5, FlashcardFsrsState.New, FlashcardFsrsState.Review),
            IntroducedNewCard: true,
            LocalDay: at.UtcDateTime.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
            Settings: paramsId is null ? null : new FlashcardSchedulingSettings(paramsId, "{\"w\":[1,2]}"));
        return (await Study().RecordReviewAsync(entry)).ReviewId;
    }

    public static string Ts(DateTimeOffset value) => value.ToUniversalTime().ToString("O", CultureInfo.InvariantCulture);

    public static string With(string body, string property, JsonNode? value)
    {
        var node = (JsonObject)JsonNode.Parse(body)!;
        node[property] = value;
        return JsonMerge.Canonical(node);
    }

    public ValueTask DisposeAsync() => Fc.DisposeAsync();
}

/// <summary>One device with a real flashcard store, syncing through the shared fake remote.</summary>
internal sealed class FlashcardSyncDevice : IAsyncDisposable
{
    private readonly ManualTimeProvider _time;
    private LibrarySession? _library;

    public FlashcardSyncDevice(string id, FakeSyncStore remote, ManualTimeProvider time)
    {
        Id = id;
        _time = time;
        Transport = new FakeSyncTransport(remote);
    }

    public string Id { get; }

    public FlashcardSyncHarness H { get; } = new();

    public FakeSyncTransport Transport { get; }

    public InMemorySyncStateStore State { get; } = new();

    public async Task<SyncRunResult> RunAsync()
    {
        _library ??= await LibraryTestKit.OpenOrCreateAsync(Transport, SyncDevice.Passphrase, 0, SyncDevice.FastKdf, default, minimumIterations: 1000);
        var engine = new SyncEngine(Transport, _library, H.Adapters.Values, State, _time, Id);
        return await engine.SyncOnceAsync(default);
    }

    /// <summary>Runs both devices in turn until a whole round changes nothing.</summary>
    public static async Task SettleAsync(params FlashcardSyncDevice[] devices)
    {
        for (var round = 0; round < 20; round++)
        {
            var activity = 0;
            foreach (var device in devices)
            {
                var result = await device.RunAsync();
                activity += result.Emitted + result.Applied + result.Merged;
                device._time.Advance(TimeSpan.FromSeconds(1));
            }
            if (activity == 0)
                return;
        }
        throw new InvalidOperationException("The devices did not settle.");
    }

    public ValueTask DisposeAsync() => H.DisposeAsync();
}
