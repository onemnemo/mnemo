using System.Net.Http;
using System.Text;
using System.Text.Json;
using Mnemo.Core.Services;
using Mnemo.Host.Contracts;
using Mnemo.Host.Events;
using Mnemo.Host.Flashcards;
using Mnemo.Host.Tests.Events;
using Mnemo.Infrastructure.Services.Flashcards.Persistence;
using Xunit;

namespace Mnemo.Host.Tests.Flashcards;

/// <summary>Flashcard writes reach the app-events channel as one library notice, from routes and from the store.</summary>
public sealed class FlashcardChangeBridgeTests
{
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);
    private static readonly TimeSpan Window = TimeSpan.FromMilliseconds(100);
    private static readonly TimeSpan Quiet = TimeSpan.FromMilliseconds(400);

    /// <summary>Long enough that a slow machine still makes all writes of a burst inside it.</summary>
    private static readonly TimeSpan BurstWindow = TimeSpan.FromMilliseconds(1500);

    [Fact]
    public async Task EveryDeckAndCardRouteMarksTheFlashcardLibraryStale()
    {
        await using var h = new FlashcardHttpHarness();
        await h.StartAsync();
        var hub = new AppEventHub();
        using var bridge = new FlashcardChangeBridge(h.Store, hub, Window);
        await using var probe = new ChangeEventProbe(hub);

        var deck = await SendAsync(h, HttpMethod.Post, "/api/decks", new { name = "Spanish", folderId = (string?)null, presetId = (string?)null });
        await ExpectOneNoticeAsync(probe);

        var deckId = JsonSerializer.Deserialize<DeckSummaryDto>(deck, Json)!.Id;
        var card = await SendAsync(h, HttpMethod.Post, $"/api/decks/{deckId}/cards", new { type = "classic", front = "gato", back = "cat" });
        await ExpectOneNoticeAsync(probe);

        var cardId = JsonSerializer.Deserialize<CardDto>(card, Json)!.Id;
        await SendAsync(h, HttpMethod.Post, "/api/cards/suspend", new { cardIds = new[] { cardId }, value = true });
        await ExpectOneNoticeAsync(probe);

        await SendAsync(h, HttpMethod.Delete, $"/api/decks/{deckId}", null);
        await ExpectOneNoticeAsync(probe);
    }

    [Fact]
    public async Task AReadOnlyRequestSaysNothing()
    {
        await using var h = new FlashcardHttpHarness();
        await h.StartAsync();
        var hub = new AppEventHub();
        using var bridge = new FlashcardChangeBridge(h.Store, hub, Window);
        await using var probe = new ChangeEventProbe(hub);

        var response = await h.Client.GetAsync("/api/decks");
        response.EnsureSuccessStatusCode();

        Assert.True(await probe.StaysQuietAsync(Quiet));
    }

    [Fact]
    public async Task AWriteThatRollsBackSaysNothing()
    {
        await using var fixture = await StoreFixture.CreateAsync();

        await Assert.ThrowsAsync<InvalidOperationException>(() =>
            fixture.Store.WriteAsync((_, _, _) => throw new InvalidOperationException("fails")));

        Assert.True(await fixture.Probe.StaysQuietAsync(Quiet));
    }

    [Fact]
    public async Task ABurstOfWritesIsOneNoticeNamingTheWindowWhenTheyShareOne()
    {
        await using var fixture = await StoreFixture.CreateAsync(BurstWindow);

        using (fixture.Origin.Use("window-a"))
        {
            for (var i = 0; i < 5; i++)
                await fixture.Store.WriteAsync(Touch);
        }

        var notice = await fixture.Probe.NextAsync();
        Assert.Equal(LibraryChangeNotifier.EventName, notice.Type);
        Assert.Equal("flashcards", notice.Data.GetProperty("scope").GetString());
        Assert.Equal(["window-a"], notice.Data.GetProperty("origins").EnumerateArray().Select(e => e.GetString()));
        Assert.False(notice.Data.GetProperty("unknown").GetBoolean());
        Assert.True(await fixture.Probe.StaysQuietAsync(BurstWindow + Quiet));
    }

    [Fact]
    public async Task WritesFromTwoWindowsInOneBurstNameBoth()
    {
        await using var fixture = await StoreFixture.CreateAsync(BurstWindow);

        using (fixture.Origin.Use("window-a"))
            await fixture.Store.WriteAsync(Touch);
        using (fixture.Origin.Use("window-b"))
            await fixture.Store.WriteAsync(Touch);

        var notice = await fixture.Probe.NextAsync();
        Assert.Equal(2, notice.Data.GetProperty("origins").GetArrayLength());
        Assert.False(notice.Data.GetProperty("unknown").GetBoolean());
    }

    [Fact]
    public async Task OneWriterWithNoWindowMarksTheBurstUnknownWithoutHidingTheOthers()
    {
        await using var fixture = await StoreFixture.CreateAsync(BurstWindow);

        using (fixture.Origin.Use("window-a"))
            await fixture.Store.WriteAsync(Touch);
        await fixture.Store.WriteAsync(Touch);

        var notice = await fixture.Probe.NextAsync();
        Assert.Equal(1, notice.Data.GetProperty("origins").GetArrayLength());
        Assert.True(notice.Data.GetProperty("unknown").GetBoolean());
    }

    [Fact]
    public async Task AWriteThatChangesNothingSaysNothing()
    {
        await using var fixture = await StoreFixture.CreateAsync();

        await fixture.Store.WriteAsync((_, _, _) => Task.CompletedTask);

        Assert.True(await fixture.Probe.StaysQuietAsync(Quiet));
    }

    [Fact]
    public async Task AWriteWithNoWindowCarriesNoOrigin()
    {
        await using var fixture = await StoreFixture.CreateAsync();

        await fixture.Store.WriteAsync(Touch);

        var notice = await fixture.Probe.NextAsync();
        Assert.Equal(0, notice.Data.GetProperty("origins").GetArrayLength());
        Assert.True(notice.Data.GetProperty("unknown").GetBoolean());
    }

    private static async Task Touch(Microsoft.Data.Sqlite.SqliteConnection conn, Microsoft.Data.Sqlite.SqliteTransaction tx, CancellationToken ct)
    {
        await using var cmd = conn.CreateCommand();
        cmd.Transaction = tx;
        cmd.CommandText = "CREATE TABLE IF NOT EXISTS probe (x INTEGER); INSERT INTO probe VALUES (1);";
        await cmd.ExecuteNonQueryAsync(ct);
    }

    private static async Task ExpectOneNoticeAsync(ChangeEventProbe probe)
    {
        var notice = await probe.NextAsync();
        Assert.Equal(LibraryChangeNotifier.EventName, notice.Type);
        Assert.Equal("flashcards", notice.Data.GetProperty("scope").GetString());
        Assert.True(await probe.StaysQuietAsync(Quiet));
    }

    private static async Task<string> SendAsync(FlashcardHttpHarness h, HttpMethod method, string path, object? body)
    {
        using var request = new HttpRequestMessage(method, path);
        if (body is not null)
            request.Content = new StringContent(JsonSerializer.Serialize(body, Json), Encoding.UTF8, "application/json");

        var response = await h.Client.SendAsync(request);
        response.EnsureSuccessStatusCode();
        return await response.Content.ReadAsStringAsync();
    }

    private sealed class StoreFixture : IAsyncDisposable
    {
        private readonly string _db;
        private readonly FlashcardChangeBridge _bridge;

        private StoreFixture(string db, FlashcardStore store, ChangeOriginAccessor origin, AppEventHub hub, TimeSpan window)
        {
            _db = db;
            Store = store;
            Origin = origin;
            Probe = new ChangeEventProbe(hub);
            _bridge = new FlashcardChangeBridge(store, hub, window);
        }

        public FlashcardStore Store { get; }

        public ChangeOriginAccessor Origin { get; }

        public ChangeEventProbe Probe { get; }

        public static async Task<StoreFixture> CreateAsync(TimeSpan? window = null)
        {
            var db = Path.Combine(Path.GetTempPath(), $"mnemo_host_fc_events_{Guid.NewGuid():N}.db");
            var origin = new ChangeOriginAccessor();
            var store = new FlashcardStore(new Notes.NoteContentHttpHarness.RecordingLogger(), db, origin: origin);
            await store.InitializeAsync();
            return new StoreFixture(db, store, origin, new AppEventHub(), window ?? Window);
        }

        public async ValueTask DisposeAsync()
        {
            _bridge.Dispose();
            await Probe.DisposeAsync();
            await Store.DisposeAsync();
            try
            {
                File.Delete(_db);
            }
            catch (IOException)
            {
                // A scratch file that outlives the run is noise, not a failure.
            }
        }
    }
}
