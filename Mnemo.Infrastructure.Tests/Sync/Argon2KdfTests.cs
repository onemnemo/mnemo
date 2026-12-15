using System.Text.Json;
using Mnemo.Infrastructure.Services.Sync.Crypto;
using Xunit;

namespace Mnemo.Infrastructure.Tests.Sync;

public sealed class Argon2KdfTests
{
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web);

    /// <summary>RFC 9106 section 5.3, the Argon2id test vector with a secret and associated data.</summary>
    [Fact]
    public void Matches_the_rfc_9106_argon2id_test_vector()
    {
        var tag = Argon2Kdf.Derive(
            Enumerable.Repeat((byte)1, 32).ToArray(),
            Enumerable.Repeat((byte)2, 16).ToArray(),
            passes: 3,
            memoryKiB: 32,
            parallelism: 4,
            length: 32,
            secret: Enumerable.Repeat((byte)3, 8).ToArray(),
            associatedData: Enumerable.Repeat((byte)4, 12).ToArray());

        Assert.Equal("0d640df58d78766c08c037a34a8b53c9d01ef0452d75b65eb52520e96b01e659", Convert.ToHexString(tag).ToLowerInvariant());
    }

    [Fact]
    public async Task A_new_library_stretches_the_passphrase_with_argon2id()
    {
        var store = new FakeSyncStore();

        var created = await LibraryTestKit.OpenOrCreateAsync(new FakeSyncTransport(store), "pw", 0, null, default);

        var header = JsonSerializer.Deserialize<LibraryHeader>(store.Objects["library/00000001.json"], Json)!;
        Assert.Equal("argon2id-v13", header.Kdf.Name);
        Assert.Equal(3, header.Kdf.Iterations);
        Assert.Equal(64 * 1024, header.Kdf.MemoryKiB);
        Assert.Equal(1, header.Kdf.Parallelism);
        var opened = await LibraryTestKit.OpenOrCreateAsync(new FakeSyncTransport(store), "pw", 1, null, default);
        Assert.Equal(created.LibraryId, opened.LibraryId);
        await Assert.ThrowsAsync<WrongPassphraseException>(() =>
            LibraryTestKit.OpenOrCreateAsync(new FakeSyncTransport(store), "nope", 1, null, default));
    }

    [Fact]
    public async Task A_library_written_with_pbkdf2_still_opens()
    {
        var store = new FakeSyncStore();
        await LibraryTestKit.OpenOrCreateAsync(new FakeSyncTransport(store), "pw", 0, SyncDevice.FastKdf, default, minimumIterations: 1000);

        var opened = await LibraryTestKit.OpenOrCreateAsync(new FakeSyncTransport(store), "pw", 1, null, default, minimumIterations: 1000);

        Assert.NotNull(opened);
    }

    [Theory]
    [InlineData(1, 64 * 1024, 1)]
    [InlineData(3, 1024, 1)]
    [InlineData(3, 64 * 1024, 0)]
    [InlineData(500, 64 * 1024, 1)]
    [InlineData(3, 8 * 1024 * 1024, 1)]
    [InlineData(3, 64 * 1024, 64)]
    public async Task A_header_with_an_argon2_cost_outside_the_allowed_range_is_refused(int passes, int memoryKiB, int lanes)
    {
        var store = new FakeSyncStore();
        await LibraryTestKit.OpenOrCreateAsync(new FakeSyncTransport(store), "pw", 0, SyncDevice.FastKdf, default, minimumIterations: 1000);
        var header = JsonSerializer.Deserialize<LibraryHeader>(store.Objects["library/00000001.json"], Json)!;
        var changed = header with { Kdf = new PassphraseKdf("argon2id-v13", passes, header.Kdf.Salt, memoryKiB, lanes) };
        store.Objects["library/00000001.json"] = JsonSerializer.SerializeToUtf8Bytes(changed, Json);

        await Assert.ThrowsAsync<SyncIntegrityException>(() =>
            LibraryTestKit.OpenOrCreateAsync(new FakeSyncTransport(store), "pw", 1, null, default));
    }

    [Fact]
    public async Task A_header_naming_an_unknown_derivation_or_format_is_refused()
    {
        var store = new FakeSyncStore();
        await LibraryTestKit.OpenOrCreateAsync(new FakeSyncTransport(store), "pw", 0, null, default);
        var header = JsonSerializer.Deserialize<LibraryHeader>(store.Objects["library/00000001.json"], Json)!;

        store.Objects["library/00000001.json"] = JsonSerializer.SerializeToUtf8Bytes(header with { Kdf = header.Kdf with { Name = "scrypt" } }, Json);
        await Assert.ThrowsAsync<SyncIntegrityException>(() =>
            LibraryTestKit.OpenOrCreateAsync(new FakeSyncTransport(store), "pw", 1, null, default));

        store.Objects["library/00000001.json"] = JsonSerializer.SerializeToUtf8Bytes(header with { Format = 9 }, Json);
        await Assert.ThrowsAsync<SyncIntegrityException>(() =>
            LibraryTestKit.OpenOrCreateAsync(new FakeSyncTransport(store), "pw", 1, null, default));

        store.Objects["library/00000001.json"] = JsonSerializer.SerializeToUtf8Bytes(header with { WrappedRing = "AAAA" }, Json);
        await Assert.ThrowsAsync<SyncIntegrityException>(() =>
            LibraryTestKit.OpenOrCreateAsync(new FakeSyncTransport(store), "pw", 1, null, default));
    }
}
