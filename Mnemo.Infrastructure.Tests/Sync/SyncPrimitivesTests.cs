using Mnemo.Core.Services.Sync;
using Mnemo.Infrastructure.Services.Sync.Codec;
using Mnemo.Infrastructure.Services.Sync.Crypto;
using Xunit;

namespace Mnemo.Infrastructure.Tests.Sync;

public sealed class SyncPrimitivesTests
{
    private static Dictionary<string, long> Vv(params (string Device, long Count)[] parts) =>
        parts.ToDictionary(p => p.Device, p => p.Count);

    [Fact]
    public void Version_vectors_tell_ancestors_from_concurrent_edits()
    {
        var x = Vv(("a", 1));
        var a2 = Vv(("a", 2));
        var b1 = Vv(("a", 1), ("b", 1));

        Assert.Equal(VersionOrder.Equal, VersionVector.Compare(x, Vv(("a", 1))));
        Assert.Equal(VersionOrder.Before, VersionVector.Compare(x, a2));
        Assert.Equal(VersionOrder.After, VersionVector.Compare(a2, x));
        Assert.Equal(VersionOrder.Concurrent, VersionVector.Compare(a2, b1));
        Assert.Equal(VersionOrder.Equal, VersionVector.Compare(new Dictionary<string, long>(), Vv(("a", 0))));
    }

    [Fact]
    public void Join_takes_the_larger_count_per_device_and_leaves_the_inputs_alone()
    {
        var a = Vv(("a", 2), ("b", 1));
        var b = Vv(("b", 3), ("c", 1));

        var joined = VersionVector.Join(a, b);

        Assert.Equal(Vv(("a", 2), ("b", 3), ("c", 1)), joined);
        Assert.Equal(1, a["b"]);
        Assert.True(VersionVector.IsCommonAncestor(Vv(("a", 1)), a, b) == false);
        Assert.True(VersionVector.IsCommonAncestor(new Dictionary<string, long>(), a, b));
    }

    [Fact]
    public void Hlc_stamps_sort_as_clocks_and_end_on_the_device_id()
    {
        var early = Hlc.Format(1000, 5, "z");
        var later = Hlc.Format(1001, 0, "a");
        var tie = Hlc.Format(1000, 5, "a");

        Assert.True(Hlc.Compare(early, later) < 0);
        Assert.True(Hlc.Compare(tie, early) < 0);
        Assert.Equal(1000, Hlc.WallMs(early));
    }

    [Fact]
    public void The_clock_never_goes_backwards_and_caps_a_remote_stamp_that_runs_far_ahead()
    {
        var time = new ManualTimeProvider();
        var clock = new HlcClock(time, "a");
        var first = clock.Next();
        var second = clock.Next();
        Assert.True(Hlc.Compare(first, second) < 0);

        clock.Observe(Hlc.Format(time.GetUtcNow().AddDays(30).ToUnixTimeMilliseconds(), 0, "b"));
        var afterSkew = clock.Next();

        var limit = time.GetUtcNow().Add(HlcClock.MaxForwardSkew).ToUnixTimeMilliseconds();
        Assert.True(Hlc.WallMs(afterSkew) <= limit);
        Assert.True(Hlc.Compare(second, afterSkew) < 0);
    }

    [Fact]
    public void Padding_hides_the_exact_size_with_little_overhead()
    {
        foreach (var length in new[] { 100, 1_000, 12_345, 1_000_000 })
        {
            var padded = SyncCodec.PaddedLength(length);
            Assert.InRange(padded, length, (int)(length * 1.12) + 1);
        }
        Assert.Equal(SyncCodec.PaddedLength(10_001), SyncCodec.PaddedLength(10_050));
    }

    [Fact]
    public void A_changeset_survives_pack_and_unpack()
    {
        var changeset = new SyncChangeset("dev", 7, new List<SyncRecord>
        {
            new("row", "r1", Hlc.Format(1, 0, "dev"), Vv(("dev", 1)), 1, false, "{\"a\":1}"),
            new("row", "r2", Hlc.Format(2, 0, "dev"), Vv(("dev", 2)), 1, true, null),
        });

        var back = SyncCodec.Unpack(SyncCodec.Pack(changeset));

        Assert.Equal(7, back.Seq);
        Assert.Equal(2, back.Records.Count);
        Assert.Equal("{\"a\":1}", back.Records[0].Body);
        Assert.True(back.Records[1].Deleted);
    }

    [Fact]
    public void Sealed_objects_open_only_in_the_slot_they_were_made_for()
    {
        var sealer = new RecordSealer(LibraryKeyRing.CreateNew());
        var plain = "secret"u8.ToArray();

        var bytes = sealer.Seal(plain, "lib|cs|dev|1");

        Assert.Equal(plain, sealer.Open(bytes, "lib|cs|dev|1"));
        Assert.Throws<SyncIntegrityException>(() => sealer.Open(bytes, "lib|cs|dev|2"));
        var flipped = (byte[])bytes.Clone();
        flipped[^1] ^= 1;
        Assert.Throws<SyncIntegrityException>(() => sealer.Open(flipped, "lib|cs|dev|1"));
        Assert.Throws<SyncIntegrityException>(() => new RecordSealer(LibraryKeyRing.CreateNew()).Open(bytes, "lib|cs|dev|1"));
    }

    [Fact]
    public void Two_seals_of_the_same_bytes_differ()
    {
        var sealer = new RecordSealer(LibraryKeyRing.CreateNew());

        Assert.NotEqual(sealer.Seal("x"u8, "a"), sealer.Seal("x"u8, "a"));
    }

    [Fact]
    public async Task A_library_unlocks_with_its_passphrase_on_another_device()
    {
        var store = new FakeSyncStore();
        var first = new FakeSyncTransport(store);
        var created = await LibrarySession.OpenOrCreateAsync(first, "pw", 0, SyncDevice.FastKdf, default, minimumIterations: 1000);

        var opened = await LibrarySession.OpenOrCreateAsync(new FakeSyncTransport(store), "pw", 1, SyncDevice.FastKdf, default, minimumIterations: 1000);

        Assert.Equal(created.LibraryId, opened.LibraryId);
        Assert.Equal(created.Sealer.Seal("x"u8, "a").Length, opened.Sealer.Seal("x"u8, "a").Length);
        var sealedByFirst = created.Sealer.Seal("hello"u8, "slot");
        Assert.Equal("hello"u8.ToArray(), opened.Sealer.Open(sealedByFirst, "slot"));
        await Assert.ThrowsAsync<WrongPassphraseException>(() =>
            LibrarySession.OpenOrCreateAsync(new FakeSyncTransport(store), "other", 1, SyncDevice.FastKdf, default, minimumIterations: 1000));
    }

    [Fact]
    public async Task A_store_cannot_force_a_weak_stretch_or_hide_a_library_the_device_knew()
    {
        var store = new FakeSyncStore();
        await LibrarySession.OpenOrCreateAsync(new FakeSyncTransport(store), "pw", 0, SyncDevice.FastKdf, default, minimumIterations: 1000);

        await Assert.ThrowsAsync<SyncIntegrityException>(() =>
            LibrarySession.OpenOrCreateAsync(new FakeSyncTransport(store), "pw", 1, SyncDevice.FastKdf, default));

        store.Objects.Clear();
        await Assert.ThrowsAsync<LibraryMissingException>(() =>
            LibrarySession.OpenOrCreateAsync(new FakeSyncTransport(store), "pw", 1, SyncDevice.FastKdf, default, minimumIterations: 1000));
    }
}
