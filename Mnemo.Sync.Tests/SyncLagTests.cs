using Mnemo.Sync.Crypto;
using Xunit;

namespace Mnemo.Sync.Tests;

/// <summary>The engine reading a store whose listings trail its writes.</summary>
public sealed class SyncLagTests
{
    [Fact]
    public async Task A_changeset_missing_from_the_listing_before_a_later_one_is_read_by_name()
    {
        var remote = new FakeSyncStore();
        var time = new ManualTimeProvider();
        var a = new SyncDevice("a", remote, time);
        var b = new SyncDevice("b", remote, time);
        a.Rows.Put("r1", "{\"n\":1}");
        await a.RunAsync();
        a.Rows.Put("r2", "{\"n\":2}");
        await a.RunAsync();
        b.Transport.HideFromListings = n => n == "devices/a/c/000000000001.chg";

        await b.RunAsync();

        Assert.Equal("{\"n\":1}", b.Rows.Items["r1"]);
        Assert.Equal("{\"n\":2}", b.Rows.Items["r2"]);
    }

    [Fact]
    public async Task A_changeset_that_really_is_not_there_yet_holds_the_cursor_back()
    {
        var remote = new FakeSyncStore();
        var time = new ManualTimeProvider();
        var a = new SyncDevice("a", remote, time);
        var b = new SyncDevice("b", remote, time);
        a.Rows.Put("r1", "{\"n\":1}");
        await a.RunAsync();
        a.Rows.Put("r2", "{\"n\":2}");
        await a.RunAsync();
        var first = remote.Objects["devices/a/c/000000000001.chg"];
        remote.Objects.Remove("devices/a/c/000000000001.chg");
        // No snapshot covers the gap either, so it can only be a late listing.
        foreach (var snapshot in remote.Objects.Keys.Where(k => k.StartsWith("devices/a/s/", StringComparison.Ordinal)).ToList())
            remote.Objects.Remove(snapshot);

        await b.RunAsync();
        Assert.Empty(b.Rows.Items);

        remote.Objects["devices/a/c/000000000001.chg"] = first;
        await b.RunAsync();
        Assert.Equal(2, b.Rows.Items.Count);
    }

    [Fact]
    public async Task A_library_hidden_by_a_lagging_listing_is_joined_and_never_created_twice()
    {
        var store = new FakeSyncStore();
        var created = await LibraryTestKit.OpenOrCreateAsync(new FakeSyncTransport(store), "pw", 0, SyncDevice.FastKdf, default, minimumIterations: 1000);
        var lagging = new FakeSyncTransport(store) { HideFromListings = n => n.StartsWith("library/", StringComparison.Ordinal) };

        var joined = await LibraryTestKit.OpenOrCreateAsync(lagging, "pw", 0, SyncDevice.FastKdf, default, minimumIterations: 1000);
        var known = await LibraryTestKit.OpenOrCreateAsync(lagging, "pw", 1, SyncDevice.FastKdf, default, minimumIterations: 1000);

        Assert.Equal(created.LibraryId, joined.LibraryId);
        Assert.Equal(created.LibraryId, known.LibraryId);
        Assert.Single(store.Objects.Keys, k => k.StartsWith("library/", StringComparison.Ordinal));
    }
}
