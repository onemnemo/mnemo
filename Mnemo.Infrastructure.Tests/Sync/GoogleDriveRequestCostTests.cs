using Xunit;

namespace Mnemo.Infrastructure.Tests.Sync;

/// <summary>How many Drive requests the common operations cost, and that the cheaper paths keep their answers.</summary>
public sealed class GoogleDriveRequestCostTests
{
    private static int Lookups(DriveRig rig) => rig.Handler.Requests.Count(r => r.StartsWith("GET /drive/v3/files?", StringComparison.Ordinal) && r.Contains("name%20%3D", StringComparison.Ordinal));

    [Fact]
    public async Task A_new_name_is_created_with_one_lookup_after_and_none_before()
    {
        var rig = new DriveRig();
        await rig.Transport.ListAsync("devices/", null, default);
        rig.Transport.TakeUsage();
        var before = Lookups(rig);

        Assert.True(await rig.Transport.PutNewAsync("devices/a/c/000000000001.chg", DriveRig.Bytes("one"), default));

        Assert.Equal(1, Lookups(rig) - before);
        var usage = rig.Transport.TakeUsage();
        Assert.Equal(1, usage.Count("files.create"));
        Assert.Equal(1, usage.Count("files.lookup"));
        Assert.Equal(0, usage.CountStarting("wait."));
    }

    [Fact]
    public async Task A_name_another_device_wrote_that_the_feed_hides_still_goes_to_the_older_file()
    {
        var handler = new FakeDriveHandler();
        var other = new DriveRig(handler);
        var rig = new DriveRig(handler);
        await rig.Transport.ListAsync("blobs/", null, default);
        Assert.True(await other.Transport.PutNewAsync("blobs/same", DriveRig.Bytes("first"), default));
        handler.FeedLag = 10;
        rig.Time.Advance(TimeSpan.FromSeconds(5));

        Assert.False(await rig.Transport.PutNewAsync("blobs/same", DriveRig.Bytes("second"), default));

        Assert.Single(handler.Live, f => f.Name == "blobs/same");
        Assert.Equal("first", System.Text.Encoding.UTF8.GetString(await rig.Transport.GetAsync("blobs/same", default)));
    }

    [Fact]
    public async Task A_library_header_the_feed_hides_is_found_before_any_create()
    {
        var handler = new FakeDriveHandler();
        var other = new DriveRig(handler);
        var rig = new DriveRig(handler);
        await rig.Transport.ListAsync("library/", null, default);
        Assert.True(await other.Transport.PutNewAsync("library/00000001.json", DriveRig.Bytes("{}"), default));
        handler.FeedLag = 10;
        rig.Time.Advance(TimeSpan.FromSeconds(5));
        rig.Transport.TakeUsage();

        Assert.False(await rig.Transport.PutNewAsync("library/00000001.json", DriveRig.Bytes("{ }"), default));

        var usage = rig.Transport.TakeUsage();
        Assert.Equal(0, usage.Count("files.create"));
        Assert.Equal(1, usage.Count("files.lookup"));
    }

    [Fact]
    public async Task A_name_the_index_already_holds_is_refused_without_any_create()
    {
        var rig = new DriveRig();
        Assert.True(await rig.Transport.PutNewAsync("blobs/x", DriveRig.Bytes("x"), default));
        rig.Transport.TakeUsage();

        Assert.False(await rig.Transport.PutNewAsync("blobs/x", DriveRig.Bytes("x"), default));

        var usage = rig.Transport.TakeUsage();
        Assert.Equal(0, usage.Count("files.create"));
        Assert.Equal(0, usage.Count("files.lookup"));
    }

    [Fact]
    public async Task Lag_waits_are_tallied_with_the_time_they_asked_for()
    {
        var rig = new DriveRig();
        await rig.Transport.PutNewAsync("blobs/gone", DriveRig.Bytes("g"), default);
        rig.Transport.TakeUsage();

        await rig.Transport.DeleteAsync("blobs/gone", default);

        var usage = rig.Transport.TakeUsage();
        Assert.Equal(1, usage.Count("wait.lagDelete"));
        Assert.Equal(TimeSpan.FromSeconds(2), usage.TimeStarting("wait."));
        Assert.Empty(await rig.Transport.ListAsync("blobs/", null, default));
    }
}
