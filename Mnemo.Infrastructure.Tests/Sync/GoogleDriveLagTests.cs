using System.Net;
using Mnemo.Core.Services.Sync;
using Mnemo.Infrastructure.Services.Sync.Transports.GoogleDrive;
using Xunit;
using static Mnemo.Infrastructure.Tests.Sync.DriveRig;

namespace Mnemo.Infrastructure.Tests.Sync;

/// <summary>Drive's listings and changes feed trailing a write, as seen against the real service.</summary>
public sealed class GoogleDriveLagTests
{
    [Fact]
    public async Task Own_writes_stay_listed_when_the_feed_is_late_and_a_rebuild_walk_misses_them()
    {
        var rig = new DriveRig();
        await rig.Transport.ListAsync("devices/", null, default);
        Assert.True(await rig.Transport.PutNewAsync("devices/a/c/000000000001.chg", Bytes("a"), default));

        rig.Handler.FeedLag = 10;
        rig.Handler.ListingLag = 1;
        rig.Handler.FailWhen(r => r.RequestUri!.AbsolutePath == "/drive/v3/changes", HttpStatusCode.BadRequest, "invalid");
        rig.Time.Advance(TimeSpan.FromSeconds(5));

        var listed = await rig.Transport.ListAsync("devices/", null, default);

        Assert.Equal("devices/a/c/000000000001.chg", Assert.Single(listed).Name);
        Assert.Equal(2, rig.Handler.Count("GET /drive/v3/files?spaces=appDataFolder&pageSize=1000"));
    }

    [Fact]
    public async Task A_file_the_late_feed_has_not_reported_is_still_read_by_name()
    {
        var writer = new DriveRig();
        var reader = new DriveRig(writer.Handler);
        await reader.Transport.ListAsync("devices/", null, default);
        writer.Handler.FeedLag = 10;

        await writer.Transport.PutNewAsync("devices/w/c/000000000001.chg", Bytes("w"), default);
        reader.Time.Advance(TimeSpan.FromSeconds(5));

        Assert.Empty(await reader.Transport.ListAsync("devices/", null, default));
        Assert.Equal(Bytes("w"), await reader.Transport.GetAsync("devices/w/c/000000000001.chg", default));
    }

    [Fact]
    public async Task A_listed_file_that_answers_404_is_looked_up_again_after_a_pause()
    {
        var rig = new DriveRig();
        await rig.Transport.PutNewAsync("blobs/a", Bytes("a"), default);
        rig.Handler.FailWhen(r => r.RequestUri!.Query.Contains("alt=media", StringComparison.Ordinal), HttpStatusCode.NotFound, "notFound");

        Assert.Equal(Bytes("a"), await rig.Transport.GetAsync("blobs/a", default));

        Assert.Equal(new[] { GoogleDriveTransport.LagWait }, rig.Delays);
    }

    [Fact]
    public async Task A_listed_file_that_is_really_gone_is_not_found_after_one_more_look()
    {
        var writer = new DriveRig();
        var reader = new DriveRig(writer.Handler);
        await writer.Transport.PutNewAsync("blobs/a", Bytes("a"), default);
        Assert.Single(await reader.Transport.ListAsync("blobs/", null, default));
        writer.Handler.FeedLag = 10;
        await writer.Transport.DeleteAsync("blobs/a", default);
        reader.Time.Advance(TimeSpan.FromSeconds(5));

        var ex = await Assert.ThrowsAsync<SyncTransportException>(() => reader.Transport.GetAsync("blobs/a", default));

        Assert.Equal(SyncTransportFailure.NotFound, ex.Failure);
        Assert.Equal(new[] { GoogleDriveTransport.LagWait }, reader.Delays);
    }

    [Fact]
    public async Task A_name_nobody_listed_is_not_found_without_waiting()
    {
        var rig = new DriveRig();

        await Assert.ThrowsAsync<SyncTransportException>(() => rig.Transport.GetAsync("blobs/none", default));

        Assert.Empty(rig.Delays);
    }

    [Fact]
    public async Task A_delete_removes_what_the_index_knows_and_what_a_second_lookup_finds()
    {
        var rig = new DriveRig();
        rig.Handler.AddForeign("blobs/x", Bytes("old"));
        await rig.Transport.ListAsync("blobs/", null, default);
        rig.Handler.ListingLag = 1;
        rig.Handler.AddForeign("blobs/x", Bytes("new"));
        rig.OnDelay = () => rig.Handler.ListingLag = 0;

        await rig.Transport.DeleteAsync("blobs/x", default);

        Assert.DoesNotContain(rig.Handler.Live, f => f.Name == "blobs/x");
    }

    [Fact]
    public async Task A_delete_finds_a_file_the_lookup_misses_through_the_index()
    {
        var writer = new DriveRig();
        var other = new DriveRig(writer.Handler);
        await other.Transport.ListAsync("blobs/", null, default);
        await writer.Transport.PutNewAsync("blobs/y", Bytes("y"), default);
        other.Time.Advance(TimeSpan.FromSeconds(5));
        Assert.Single(await other.Transport.ListAsync("blobs/", null, default));
        writer.Handler.ListingLag = 1;

        await other.Transport.DeleteAsync("blobs/y", default);

        Assert.Empty(writer.Handler.Live);
    }
}
