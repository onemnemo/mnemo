using System.Net;
using Xunit;
using static Mnemo.Infrastructure.Tests.Sync.DriveRig;

namespace Mnemo.Infrastructure.Tests.Sync;

/// <summary>The Drive index and feed position kept between runs.</summary>
public sealed class GoogleDriveIndexCacheTests
{
    private const string Walk = "GET /drive/v3/files?spaces=appDataFolder&pageSize=1000";
    private const string Feed = "GET /drive/v3/changes?";

    [Fact]
    public async Task A_restart_reads_only_the_feed_from_the_stored_position()
    {
        var handler = new FakeDriveHandler();
        var cache = new MemorySyncCacheStore();
        var time = new ManualTimeProvider();
        handler.AddForeign("devices/x/c/000000000001.chg", Bytes("x"));
        var first = new DriveRig(handler, cache, time);
        Assert.True(await first.Transport.PutNewAsync("devices/a/c/000000000001.chg", Bytes("a"), default));
        Assert.Single(cache.Entries);

        handler.AddForeign("devices/y/c/000000000001.chg", Bytes("y"));
        var walks = handler.Count(Walk);
        var feeds = handler.Count(Feed);
        var restarted = new DriveRig(handler, cache, time);
        var listed = await restarted.Transport.ListAsync("devices/", null, default);

        Assert.Equal(
            new[] { "devices/a/c/000000000001.chg", "devices/x/c/000000000001.chg", "devices/y/c/000000000001.chg" },
            listed.Select(o => o.Name));
        Assert.Equal(walks, handler.Count(Walk));
        Assert.Equal(feeds + 1, handler.Count(Feed));
    }

    [Fact]
    public async Task Another_account_never_reads_the_index_of_the_first()
    {
        var handler = new FakeDriveHandler();
        var cache = new MemorySyncCacheStore();
        handler.AddForeign("blobs/mine", Bytes("m"));
        await new DriveRig(handler, cache).Transport.ListAsync("blobs/", null, default);

        handler.Account = "account-2";
        handler.Clear();
        handler.AddForeign("blobs/theirs", Bytes("t"));
        handler.AddForeign("blobs/more", Bytes("t"));
        var other = new DriveRig(handler, cache);
        var listed = await other.Transport.ListAsync("blobs/", null, default);

        Assert.Equal(new[] { "blobs/more", "blobs/theirs" }, listed.Select(o => o.Name));
        Assert.Equal(2, handler.Count(Walk));
        Assert.Equal(2, cache.Entries.Count);
    }

    [Fact]
    public async Task A_stored_position_the_feed_rejects_is_discarded_and_the_folder_walked()
    {
        var handler = new FakeDriveHandler();
        var cache = new MemorySyncCacheStore();
        handler.AddForeign("blobs/one", Bytes("1"));
        handler.AddForeign("blobs/two", Bytes("2"));
        await new DriveRig(handler, cache).Transport.ListAsync("blobs/", null, default);
        var stale = cache.Entries.Values.Single();

        handler.Clear();
        handler.AddForeign("blobs/fresh", Bytes("f"));
        var restarted = new DriveRig(handler, cache);

        Assert.Equal("blobs/fresh", Assert.Single(await restarted.Transport.ListAsync("blobs/", null, default)).Name);
        Assert.Equal(2, handler.Count(Walk));
        Assert.NotEqual(stale, cache.Entries.Values.Single());
        Assert.DoesNotContain("blobs/one", cache.Entries.Values.Single(), StringComparison.Ordinal);
    }

    [Fact]
    public async Task A_cache_entry_that_cannot_be_read_costs_one_walk()
    {
        var handler = new FakeDriveHandler();
        var cache = new MemorySyncCacheStore();
        handler.AddForeign("blobs/one", Bytes("1"));
        cache.Entries["google-drive-index/account-1"] = "{not json";

        var rig = new DriveRig(handler, cache);

        Assert.Single(await rig.Transport.ListAsync("blobs/", null, default));
        Assert.Equal(1, handler.Count(Walk));
        Assert.Contains("blobs/one", cache.Entries["google-drive-index/account-1"], StringComparison.Ordinal);
    }

    [Fact]
    public async Task An_account_that_cannot_say_who_it_is_runs_without_a_cache_and_is_asked_again_later()
    {
        var handler = new FakeDriveHandler();
        var cache = new MemorySyncCacheStore();
        for (var i = 0; i < 2; i++)
            handler.FailWhen(r => r.RequestUri!.AbsolutePath == "/drive/v3/about", HttpStatusCode.Forbidden, "insufficientFilePermissions");
        handler.AddForeign("blobs/a", Bytes("a"));
        var rig = new DriveRig(handler, cache);

        Assert.Single(await rig.Transport.ListAsync("blobs/", null, default));
        Assert.Empty(cache.Entries);

        rig.Time.Advance(TimeSpan.FromSeconds(15));
        await rig.Transport.ListAsync("blobs/", null, default);
        Assert.Contains("blobs/a", cache.Entries["google-drive-index/account-1"], StringComparison.Ordinal);
    }

    [Fact]
    public async Task Writes_to_the_cache_are_spaced_out()
    {
        var handler = new FakeDriveHandler();
        var cache = new MemorySyncCacheStore();
        var rig = new DriveRig(handler, cache);

        for (var i = 0; i < 20; i++)
            await rig.Transport.PutNewAsync($"blobs/{i}", Bytes("b"), default);
        Assert.Equal(1, cache.Writes);

        rig.Time.Advance(TimeSpan.FromSeconds(15));
        await rig.Transport.ListAsync("blobs/", null, default);
        Assert.Equal(2, cache.Writes);
        Assert.Contains("blobs/19", cache.Entries.Values.Single(), StringComparison.Ordinal);
    }

    [Fact]
    public async Task The_file_cache_replaces_an_entry_whole_and_forgets_it_on_delete()
    {
        var directory = Path.Combine(Path.GetTempPath(), "mnemo-sync-cache-" + Guid.NewGuid().ToString("N"));
        try
        {
            var store = new Mnemo.Infrastructure.Services.Sync.State.FileSyncCacheStore(directory);
            Assert.Null(await store.GetAsync("google-drive-index/a", default));

            await store.SetAsync("google-drive-index/a", "one", default);
            await store.SetAsync("google-drive-index/a", "two", default);
            await store.SetAsync("google-drive-index/b", "other", default);

            Assert.Equal("two", await store.GetAsync("google-drive-index/a", default));
            Assert.Equal(2, Directory.GetFiles(directory).Length);
            await store.DeleteAsync("google-drive-index/a", default);
            Assert.Null(await store.GetAsync("google-drive-index/a", default));
            Assert.Equal("other", await store.GetAsync("google-drive-index/b", default));
        }
        finally
        {
            if (Directory.Exists(directory))
                Directory.Delete(directory, true);
        }
    }
}
