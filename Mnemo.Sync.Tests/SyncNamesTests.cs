using Mnemo.Sync.Codec;
using Mnemo.Sync.Engine;

namespace Mnemo.Sync.Tests;

/// <summary>The names and associated data of cloud objects are a stored format. The expected text here is written out in full on purpose.</summary>
public sealed class SyncNamesTests
{
    [Fact]
    public async Task Objects_in_the_cloud_keep_their_names_and_open_with_the_same_associated_data()
    {
        var remote = new FakeSyncStore();
        var device = new SyncDevice("a", remote, new ManualTimeProvider());
        device.Rows.Put("r1", """{"v":1}""");
        await device.RunAsync();

        Assert.Equal(
            ["devices/a/c/000000000001.chg", "devices/a/s/000000000001-000000000001.snp", "devices/a/s/000000000001.cur", "library/00000001.json"],
            remote.Objects.Keys);
        var library = await LibraryTestKit.OpenOrCreateAsync(device.Transport, SyncDevice.Passphrase, 0, SyncDevice.FastKdf, default, minimumIterations: 1000);
        var id = library.LibraryId;
        Assert.Equal("r1", SyncCodec.Unpack(library.Sealer.Open(remote.Objects["devices/a/c/000000000001.chg"], $"{id}|cs|a|1")).Records.Single().EntityId);
        Assert.NotNull(SyncCodec.UnpackSnapshot(library.Sealer.Open(remote.Objects["devices/a/s/000000000001-000000000001.snp"], $"{id}|ss|a|1")));
        Assert.NotNull(SyncCodec.UnpackSnapshot(library.Sealer.Open(remote.Objects["devices/a/s/000000000001.cur"], $"{id}|sp|a|1")));
    }

    [Fact]
    public void Names_and_associated_data_are_built_as_they_always_were()
    {
        Assert.Equal("devices/d1/c/000000000042.chg", SyncNames.Changeset("d1", 42));
        Assert.Equal("devices/d1/s/000000000007-000000000042.snp", SyncNames.Snapshot("d1", 7, 42));
        Assert.Equal("devices/d1/s/000000000007.cur", SyncNames.Progress("d1", 7));
        Assert.Equal("blobs/b1", SyncNames.Blob("b1"));
        Assert.Equal("lib|cs|d1|42", SyncNames.ChangesetData("lib", "d1", 42));
        Assert.Equal("lib|ss|d1|7", SyncNames.SnapshotData("lib", "d1", 7));
        Assert.Equal("lib|sp|d1|7", SyncNames.ProgressData("lib", "d1", 7));
        Assert.Equal("lib|blob|b1", SyncNames.BlobData("lib", "b1"));
    }

    [Fact]
    public void Every_name_parses_back_and_a_foreign_name_does_not()
    {
        Assert.True(SyncNames.TryParseChangeset("devices/d1/c/000000000042.chg", out var device, out var seq));
        Assert.Equal(("d1", 42L), (device, seq));
        Assert.True(SyncNames.TryParseSnapshot("devices/d1/s/000000000007-000000000042.snp", out device, out var number, out var ownSeq));
        Assert.Equal(("d1", 7L, 42L), (device, number, ownSeq));
        Assert.True(SyncNames.TryParseProgress("devices/d1/s/000000000007.cur", out device, out number));
        Assert.Equal(("d1", 7L), (device, number));
        Assert.Equal("d1", SyncNames.DeviceOf("devices/d1/c/000000000042.chg"));

        foreach (var name in new[] { "devices/d1/s/000000000042.chg", "devices/d1/c/x.chg", "devices/d1/c/-1.chg", "other/d1/c/000000000042.chg", "library/00000001.json" })
            Assert.False(SyncNames.TryParseChangeset(name, out _, out _), name);
        Assert.Null(SyncNames.DeviceOf("library/00000001.json"));
        Assert.Null(SyncNames.DeviceOf("blobs/b1"));
    }
}
