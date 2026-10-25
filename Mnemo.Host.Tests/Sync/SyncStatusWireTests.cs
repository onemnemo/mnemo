using System.Text.Json;
using Mnemo.Host.Sync;
using Mnemo.Infrastructure.Services.Sync.Engine;

namespace Mnemo.Host.Tests.Sync;

/// <summary>What the sync routes and pushes put on the wire, against the names in <c>mnemo-web/src/sync/types.ts</c>.</summary>
public sealed class SyncStatusWireTests
{
    private static readonly JsonSerializerOptions WireJson = new(JsonSerializerDefaults.Web);

    [Fact]
    public void The_status_carries_the_names_the_page_reads()
    {
        var status = new SyncStatusDto(
            7,
            SyncWire.Ready,
            SyncWire.Paused,
            new SyncAccountDto(true),
            "hasLibrary",
            "declined",
            new DateTimeOffset(2026, 10, 25, 12, 0, 0, TimeSpan.Zero),
            null,
            UserPaused: false,
            TurnedOffReason: null,
            new SyncPauseDto("bulkDelete", "note", 60, 100, new Dictionary<string, int> { ["flashcard-card"] = 3 }),
            new SyncRunCountsDto(1, 2, 3, 4, 5, 6, 7, 8, 9, 10),
            new SyncErrorDto("offline"),
            2);

        var wire = JsonSerializer.Serialize(status, WireJson);

        foreach (var expected in new[]
        {
            "\"revision\":7", "\"availability\":\"ready\"", "\"state\":\"paused\"", "\"account\":{\"connected\":true}",
            "\"cloud\":\"hasLibrary\"", "\"signInError\":\"declined\"", "\"lastSyncedAt\":\"2026-10-25T12:00:00+00:00\"",
            "\"nextRetryAt\":null", "\"userPaused\":false", "\"turnedOffReason\":null",
            "\"pause\":{\"reason\":\"bulkDelete\",\"kind\":\"note\",\"count\":60,\"total\":100,\"localItems\":{\"flashcard-card\":3}}",
            "\"emitted\":1", "\"fetched\":2", "\"applied\":3", "\"merged\":4", "\"pending\":5", "\"quarantined\":6", "\"failed\":7",
            "\"blobsUploaded\":8", "\"blobsDownloaded\":9", "\"blobsWanted\":10", "\"error\":{\"code\":\"offline\"}", "\"quarantinedDevices\":2",
        })
        {
            Assert.Contains(expected, wire, StringComparison.Ordinal);
        }
    }

    [Theory]
    [InlineData(SyncPauseReason.BulkDelete, "bulkDelete")]
    [InlineData(SyncPauseReason.DeviceIdentityConflict, "deviceIdentityConflict")]
    [InlineData(SyncPauseReason.LibraryChanged, "libraryChanged")]
    [InlineData(SyncPauseReason.StorageFull, "storageFull")]
    [InlineData(SyncPauseReason.SignedOut, "signedOut")]
    [InlineData(SyncPauseReason.ChangesTooLarge, "changesTooLarge")]
    public void Every_engine_pause_has_its_page_name(SyncPauseReason reason, string expected)
    {
        Assert.Equal(expected, SyncWire.Pause(reason));
    }

    [Fact]
    public void No_engine_pause_is_left_without_a_name()
    {
        Assert.Equal(6, Enum.GetValues<SyncPauseReason>().Length);
    }

    [Fact]
    public void An_applied_run_names_its_kinds_and_drops_the_ids_of_a_kind_past_the_cap()
    {
        var many = Enumerable.Range(0, SyncHints.MaxIdsPerKind + 1).Select(i => "c" + i).ToList();
        var result = new SyncRunResult(0, 0, 0, 0, 0)
        {
            AppliedIds = new Dictionary<string, IReadOnlyList<string>> { ["note"] = new[] { "n1", "n1" }, ["flashcard-card"] = many },
        };

        var wire = JsonSerializer.Serialize(SyncAppliedDto.From(result), WireJson);

        Assert.Equal("{\"kinds\":[\"flashcard-card\",\"note\"],\"ids\":{\"note\":[\"n1\"]}}", wire);
        Assert.Null(SyncAppliedDto.From(new SyncRunResult(0, 0, 0, 0, 0)));
    }
}
