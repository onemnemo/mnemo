using System.Text.Json;
using Mnemo.Core.Models;
using Mnemo.Core.Services;
using Mnemo.Host.Events;
using Mnemo.Host.Notes;
using Mnemo.Host.Tests.Events;
using Mnemo.Infrastructure.Services.Library;
using Mnemo.Infrastructure.Services.Databases.Persistence;
using Mnemo.Infrastructure.Services.Notes.Persistence;
using Xunit;

namespace Mnemo.Host.Tests.Notes;

/// <summary>Each way a note or folder changes reaches the app-events channel, over a real commit store.</summary>
public sealed class NoteChangeBridgeTests : IAsyncLifetime
{
    private static readonly TimeSpan Window = TimeSpan.FromMilliseconds(100);
    private static readonly TimeSpan Quiet = TimeSpan.FromMilliseconds(400);

    /// <summary>Long enough that a slow machine still makes all writes of a burst inside it.</summary>
    private static readonly TimeSpan BurstWindow = TimeSpan.FromMilliseconds(1500);

    private readonly string _directory = Path.Combine(Path.GetTempPath(), "mnemo-host-note-events", Guid.NewGuid().ToString("N"));
    private readonly ChangeOriginAccessor _origin = new();
    private readonly AppEventHub _hub = new();
    private NoteCommitStore _store = null!;
    private NoteChangeBridge _bridge = null!;
    private ChangeEventProbe _probe = null!;

    public async Task InitializeAsync()
    {
        Directory.CreateDirectory(_directory);
        var logger = new NoteContentHttpHarness.RecordingLogger();
        var db = Path.Combine(_directory, "mnemo.db");
        _store = new NoteCommitStore(logger, db, origin: _origin);
        await new DatabaseStore(_store, logger).InitializeAsync();
        _bridge = new NoteChangeBridge(_store, _hub, logger, Window);
        _probe = new ChangeEventProbe(_hub);
    }

    public async Task DisposeAsync()
    {
        await _probe.DisposeAsync();
        _bridge.Dispose();
        await _store.DisposeAsync();
        try
        {
            Directory.Delete(_directory, recursive: true);
        }
        catch (IOException)
        {
            // A scratch directory that outlives the run is noise, not a failure.
        }
    }

    private async Task<string> SeedAsync()
    {
        var note = new Note { NoteId = Guid.NewGuid().ToString(), Title = "Seed" };
        await _store.PutAsync(note);
        await NextPairAsync();
        return note.NoteId;
    }

    /// <summary>Reads the note event and the library event that follow one note write.</summary>
    private async Task<(JsonElement Note, JsonElement Library)> NextPairAsync()
    {
        var first = await _probe.NextAsync();
        Assert.Equal(NoteChangeBridge.EventName, first.Type);
        var second = await _probe.NextAsync();
        Assert.Equal(LibraryChangeNotifier.EventName, second.Type);
        return (first.Data, second.Data);
    }

    [Fact]
    public async Task ACommitPublishesTheNewVersionAndMarksTheLibraryStale()
    {
        var id = await SeedAsync();

        var result = await _store.CommitAsync(id, [], baseVer: 1, requestId: "r1");
        var (note, library) = await NextPairAsync();

        Assert.Equal(id, note.GetProperty("noteId").GetString());
        Assert.Equal(result.Ver, note.GetProperty("ver").GetInt64());
        Assert.Equal("content", note.GetProperty("kind").GetString());
        Assert.Equal("notes", library.GetProperty("scope").GetString());
    }

    [Fact]
    public async Task AStaleOrReplayedCommitPublishesNothing()
    {
        var id = await SeedAsync();
        await _store.CommitAsync(id, [], baseVer: 1, requestId: "r1");
        await NextPairAsync();

        await _store.CommitAsync(id, [], baseVer: 1, requestId: "r2");
        await _store.CommitAsync(id, [], baseVer: 2, requestId: "r1");

        Assert.True(await _probe.StaysQuietAsync(Quiet));
    }

    [Fact]
    public async Task AMetadataWriteIsReportedAsMetadataAtTheUnchangedVersion()
    {
        var id = await SeedAsync();
        var stored = await _store.CommitAsync(id, [], baseVer: 1, requestId: "r1");
        await NextPairAsync();

        var metadata = new NoteMetadata("Renamed", null, null, 0, false, null, null, null, [], string.Empty);
        await _store.UpdateMetadataAsync(id, metadata);
        var (note, _) = await NextPairAsync();

        Assert.Equal("metadata", note.GetProperty("kind").GetString());
        Assert.Equal(stored.Ver, note.GetProperty("ver").GetInt64());
    }

    [Fact]
    public async Task ACreateIsReportedAsContentWithTheNewVersion()
    {
        var note = new Note { NoteId = Guid.NewGuid().ToString(), Title = "New" };

        var put = await _store.PutAsync(note);
        var (published, _) = await NextPairAsync();

        Assert.Equal("content", published.GetProperty("kind").GetString());
        Assert.Equal(put.Ver, published.GetProperty("ver").GetInt64());
    }

    [Fact]
    public async Task ADeleteAndAMoveToTheTrashAreReportedAsDeleted()
    {
        var hard = await SeedAsync();
        await _store.DeleteAsync(hard);
        var (afterDelete, _) = await NextPairAsync();
        Assert.Equal("deleted", afterDelete.GetProperty("kind").GetString());
        Assert.Equal(hard, afterDelete.GetProperty("noteId").GetString());

        var held = await SeedAsync();
        await _store.CaptureNoteAsync(held, "entry-1");
        var (afterCapture, _) = await NextPairAsync();
        Assert.Equal("deleted", afterCapture.GetProperty("kind").GetString());
        Assert.Equal(held, afterCapture.GetProperty("noteId").GetString());
    }

    [Fact]
    public async Task RestoringFromTheTrashMarksOnlyTheLibraryStale()
    {
        var id = await SeedAsync();
        await _store.CaptureNoteAsync(id, "entry-1");
        await NextPairAsync();

        await _store.RestoreNoteAsync("entry-1");
        var library = await _probe.NextAsync();

        Assert.Equal(LibraryChangeNotifier.EventName, library.Type);
        Assert.Equal("notes", library.Data.GetProperty("scope").GetString());
        Assert.True(await _probe.StaysQuietAsync(Quiet));
    }

    [Fact]
    public async Task FolderWritesMarkTheSharedTreeStaleAndNameTheWindow()
    {
        var logger = new NoteContentHttpHarness.RecordingLogger();
        var library = new LibraryStore(logger, Path.Combine(_directory, "library.db"));
        using var bridge = new LibraryFolderChangeBridge(library, _hub, _origin, Window);
        var folders = new LibraryFolderService(library);

        using (_origin.Use("window-a"))
        {
            var created = await folders.CreateAsync("Maths", null);
            Assert.True(created.IsSuccess);
        }
        var notice = await _probe.NextAsync();

        Assert.Equal(LibraryChangeNotifier.EventName, notice.Type);
        Assert.Equal(LibraryFolderChangeBridge.Scope, notice.Data.GetProperty("scope").GetString());
        Assert.Contains("window-a", notice.Data.GetRawText());
        Assert.True(await _probe.StaysQuietAsync(Quiet));
        await library.DisposeAsync();
    }

    [Fact]
    public async Task TheNoticeNamesTheWindowThatWroteAndLeavesOutWritesWithNone()
    {
        var id = await SeedAsync();

        using (_origin.Use("window-a"))
            await _store.CommitAsync(id, [], baseVer: 1, requestId: "r1");
        var (tagged, taggedLibrary) = await NextPairAsync();
        Assert.Equal("window-a", tagged.GetProperty("origin").GetString());
        Assert.Equal(["window-a"], taggedLibrary.GetProperty("origins").EnumerateArray().Select(e => e.GetString()));

        await _store.CommitAsync(id, [], baseVer: 2, requestId: "r2");
        var (untagged, _) = await NextPairAsync();
        Assert.Equal(JsonValueKind.Null, untagged.GetProperty("origin").ValueKind);
    }

    [Fact]
    public async Task ABurstOfWritesIsOneLibraryNoticeNamingEveryWindow()
    {
        var id = await SeedAsync();
        _bridge.Dispose();
        _bridge = new NoteChangeBridge(_store, _hub, new NoteContentHttpHarness.RecordingLogger(), BurstWindow);

        // Held inside one window of the notifier, so the two writes fold together.
        using (_origin.Use("window-a"))
            await _store.CommitAsync(id, [], baseVer: 1, requestId: "r1");
        using (_origin.Use("window-b"))
            await _store.CommitAsync(id, [], baseVer: 2, requestId: "r2");

        var events = new List<(string Type, JsonElement Data)>();
        for (var i = 0; i < 3; i++)
            events.Add(await _probe.NextAsync());

        var library = events.Single(e => e.Type == LibraryChangeNotifier.EventName);
        Assert.Equal(2, library.Data.GetProperty("origins").GetArrayLength());
        Assert.Equal(2, events.Count(e => e.Type == NoteChangeBridge.EventName));
        Assert.True(await _probe.StaysQuietAsync(BurstWindow + Quiet));
    }

    [Fact]
    public async Task ADisposedBridgeStopsPublishing()
    {
        var id = await SeedAsync();
        _bridge.Dispose();

        await _store.CommitAsync(id, [], baseVer: 1, requestId: "r1");

        Assert.True(await _probe.StaysQuietAsync(Quiet));
    }
}
