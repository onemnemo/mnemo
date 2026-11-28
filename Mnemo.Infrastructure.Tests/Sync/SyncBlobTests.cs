using System.Security.Cryptography;
using Microsoft.Data.Sqlite;
using Mnemo.Sync.Tests;
using Mnemo.Sync;
using Mnemo.Infrastructure.Services;
using Mnemo.Infrastructure.Services.Sync.Assets;
using Mnemo.Sync.Assets;
using Mnemo.Sync.Crypto;
using Mnemo.Sync.State;
using Xunit;
using static Mnemo.Infrastructure.Tests.Sync.BlobSyncTestKit;

namespace Mnemo.Infrastructure.Tests.Sync;

public sealed class SyncBlobTests : IDisposable
{
    private readonly BlobSyncTestKit _kit = new();

    public void Dispose() => _kit.Dispose();

    private bool IsBlob(string name) => name.StartsWith("blobs/", StringComparison.Ordinal);

    [Fact]
    public async Task An_image_named_by_a_record_reaches_the_other_device()
    {
        var a = _kit.Device("a");
        var b = _kit.Device("b");
        var (name, bytes) = await _kit.ImageAsync("a");
        a.Rows.Put("r1", Body(name));

        var sent = await a.RunAsync();
        var received = await b.RunAsync();

        Assert.Equal(1, sent.BlobsUploaded);
        Assert.Equal(1, received.BlobsDownloaded);
        Assert.Equal(0, received.BlobsWanted);
        Assert.Equal(Body(name), b.Rows.Items["r1"]);
        Assert.Equal(bytes, File.ReadAllBytes(_kit.PathOn("b", name)));
        Assert.False(b.PendingAssets!.IsPending(name));
    }

    [Fact]
    public async Task The_blob_is_written_before_the_changeset_that_names_it()
    {
        var a = _kit.Device("a");
        var (name, _) = await _kit.ImageAsync("a");
        a.Rows.Put("r1", Body(name));

        await a.RunAsync();

        var blob = _kit.Remote.WriteOrder.FindIndex(IsBlob);
        var changeset = _kit.Remote.WriteOrder.FindIndex(n => n.StartsWith("devices/a/c/", StringComparison.Ordinal));
        Assert.True(blob >= 0 && changeset >= 0);
        Assert.True(blob < changeset);
    }

    [Fact]
    public async Task The_remote_sees_neither_the_image_bytes_nor_its_content_hash()
    {
        var a = _kit.Device("a");
        var (name, bytes) = await _kit.ImageAsync("a");
        a.Rows.Put("r1", Body(name));

        await a.RunAsync();

        var blobName = Assert.Single(_kit.BlobNames());
        Assert.DoesNotContain(name[..64], blobName, StringComparison.Ordinal);
        Assert.NotEqual(Convert.ToHexStringLower(SHA256.HashData(bytes)), blobName["blobs/".Length..]);
        Assert.Equal(-1, _kit.Remote.Objects[blobName].AsSpan().IndexOf(bytes.AsSpan(1000, 64)));
    }

    [Fact]
    public async Task Two_image_sizes_in_one_padding_bucket_seal_to_the_same_length()
    {
        var a = _kit.Device("a");
        var b = _kit.Device("b");
        var (small, smallBytes) = await _kit.ImageAsync("a", length: 4000, seed: 1);
        var (large, largeBytes) = await _kit.ImageAsync("a", length: 4050, seed: 2);
        a.Rows.Put("r1", Body(small, large));

        await a.RunAsync();
        await b.RunAsync();

        var lengths = _kit.BlobNames().Select(n => _kit.Remote.Objects[n].Length).ToList();
        Assert.Equal(2, lengths.Count);
        Assert.Equal(lengths[0], lengths[1]);
        Assert.Equal(smallBytes, File.ReadAllBytes(_kit.PathOn("b", small)));
        Assert.Equal(largeBytes, File.ReadAllBytes(_kit.PathOn("b", large)));
    }

    [Fact]
    public async Task A_local_file_that_no_longer_holds_its_name_is_never_uploaded()
    {
        var a = _kit.Device("a");
        var (name, _) = await _kit.ImageAsync("a");
        File.WriteAllBytes(_kit.PathOn("a", name), Png(4096, 42));
        a.Rows.Put("r1", Body(name));

        var result = await a.RunAsync();

        Assert.Equal(0, result.BlobsUploaded);
        Assert.Empty(_kit.BlobNames());
        Assert.Contains(_kit.Remote.Objects.Keys, k => k.StartsWith("devices/a/c/", StringComparison.Ordinal));
        Assert.Contains(name, (await a.State.LoadAsync(default))!.UnsentBlobs);
    }

    [Fact]
    public async Task A_lost_reply_to_a_blob_upload_is_retried_cleanly()
    {
        var a = _kit.Device("a");
        var b = _kit.Device("b");
        var (name, bytes) = await _kit.ImageAsync("a");
        a.Rows.Put("r1", Body(name));
        await a.RunAsync();
        var (second, secondBytes) = await _kit.ImageAsync("a", seed: 7);
        a.Rows.Put("r2", Body(second));
        a.Transport.LoseNextPutReply = true;

        await Assert.ThrowsAsync<SyncTransportException>(() => a.RunAsync());
        Assert.DoesNotContain(_kit.Remote.Objects.Keys, k => k.EndsWith("000000000002.chg", StringComparison.Ordinal));

        await a.RunAsync();
        await b.RunAsync();

        Assert.Equal(2, _kit.BlobNames().Count);
        Assert.Equal(bytes, File.ReadAllBytes(_kit.PathOn("b", name)));
        Assert.Equal(secondBytes, File.ReadAllBytes(_kit.PathOn("b", second)));
    }

    [Fact]
    public async Task A_file_missing_locally_lets_the_changeset_go_and_follows_once_it_is_back()
    {
        var a = _kit.Device("a");
        var b = _kit.Device("b");
        var (name, bytes) = await _kit.ImageAsync("a");
        a.Rows.Put("r1", Body(name));
        a.Assets = new VanishingAssets(a.Assets!);

        var first = await a.RunAsync();

        Assert.Equal(1, first.Emitted);
        Assert.Empty(_kit.BlobNames());
        Assert.Contains(_kit.Remote.Objects.Keys, k => k.StartsWith("devices/a/c/", StringComparison.Ordinal));

        a.Assets = ((VanishingAssets)a.Assets).Inner;
        var second = await a.RunAsync();
        await b.RunAsync();

        Assert.Equal(1, second.BlobsUploaded);
        Assert.Equal(bytes, File.ReadAllBytes(_kit.PathOn("b", name)));
    }

    [Fact]
    public async Task A_blob_named_by_two_records_uploads_once()
    {
        var a = _kit.Device("a");
        var (name, _) = await _kit.ImageAsync("a");
        a.Transport.MaxObjectBytes = 6000;
        var padded = $"{{\"images\":\"{name}\",\"pad\":\"{new string('p', 1600)}\"}}";
        a.Rows.Put("r1", padded);
        a.Rows.Put("r2", padded);

        var result = await a.RunAsync();

        Assert.Equal(2, _kit.Remote.Objects.Keys.Count(k => k.StartsWith("devices/a/c/", StringComparison.Ordinal)));
        Assert.Equal(1, result.BlobsUploaded);
        Assert.Single(_kit.Remote.WriteOrder, IsBlob);
    }

    [Fact]
    public async Task An_engine_without_an_asset_store_moves_no_blobs_and_keeps_no_blob_state()
    {
        var path = Path.Combine(_kit.Root, "plain.db");
        Directory.CreateDirectory(_kit.Root);
        var a = new SyncDevice("a", _kit.Remote, _kit.Time);
        var b = new SyncDevice("b", _kit.Remote, _kit.Time, state: new SqliteSyncStateStore(path)) { PendingAssets = new SyncPendingAssets() };
        var name = new string('b', 64) + ".png";
        a.Rows.Put("r1", Body(name));

        var sent = await a.RunAsync();
        var received = await b.RunAsync();

        Assert.Empty(_kit.BlobNames());
        Assert.Equal(0, sent.BlobsUploaded);
        Assert.Equal(0, received.BlobsWanted);
        Assert.Equal(1, received.Applied);
        Assert.False(b.PendingAssets.IsPending(name));
        await using var connection = new SqliteConnection($"Data Source={path};Pooling=False");
        await connection.OpenAsync();
        await using var command = connection.CreateCommand();
        command.CommandText = """
            SELECT (SELECT COUNT(*) FROM sync_meta WHERE key LIKE '%blob%')
                 + (SELECT COUNT(*) FROM sync_wanted)
                 + (SELECT COUNT(*) FROM sync_blob_uploaded)
                 + (SELECT COUNT(*) FROM sync_blob_unsent)
            """;
        Assert.Equal(0L, (long)(await command.ExecuteScalarAsync())!);
    }

    [Fact]
    public async Task A_five_megabyte_image_round_trips()
    {
        var a = _kit.Device("a");
        var b = _kit.Device("b");
        var (name, bytes) = await _kit.ImageAsync("a", length: 5 * 1024 * 1024, seed: 3);
        a.Rows.Put("r1", Body(name));

        await a.RunAsync();
        var result = await b.RunAsync();

        Assert.Equal(1, result.BlobsDownloaded);
        Assert.Equal(bytes, File.ReadAllBytes(_kit.PathOn("b", name)));
    }

    [Theory]
    [InlineData(20L * 1024 * 1024, false)]
    [InlineData(32L * 1024 * 1024, true)]
    public async Task An_image_at_the_size_limit_fits_only_a_store_with_room_for_it(long maxObjectBytes, bool fits)
    {
        var a = _kit.Device("a");
        var b = _kit.Device("b");
        a.Transport.MaxObjectBytes = maxObjectBytes;
        a.Transport.EnforceMaxObjectBytes = true;
        var (name, bytes) = await _kit.ImageAsync("a", length: (int)ImageContentType.MaxImageBytes, seed: 4);
        a.Rows.Put("r1", Body(name));

        var sent = await a.RunAsync();
        var received = await b.RunAsync();

        Assert.Equal(fits ? 0 : 1, sent.BlobsSkipped);
        Assert.Equal(Body(name), b.Rows.Items["r1"]);
        Assert.Equal(fits, File.Exists(_kit.PathOn("b", name)));
        if (fits)
            Assert.Equal(bytes, File.ReadAllBytes(_kit.PathOn("b", name)));
        else
            Assert.Equal(1, received.BlobsWanted);
    }

    [Fact]
    public async Task A_blob_the_cloud_refuses_as_too_large_is_dropped_and_does_not_block_the_outbox()
    {
        var a = _kit.Device("a");
        var b = _kit.Device("b");
        a.Transport.RefuseBeyondBytes = 6000;
        var (big, _) = await _kit.ImageAsync("a", length: 20000, seed: 7);
        a.Rows.Put("r1", Body(big));
        a.Rows.Put("r2", "{\"title\":\"plain\"}");

        var first = await a.RunAsync();
        var second = await a.RunAsync();
        await b.RunAsync();

        Assert.Equal(1, first.BlobsSkipped);
        Assert.Equal(0, second.BlobsSkipped);
        Assert.Equal("{\"title\":\"plain\"}", b.Rows.Items["r2"]);
        Assert.Equal(Body(big), b.Rows.Items["r1"]);
    }

    [Fact]
    public void References_are_whole_content_names_only_each_once()
    {
        var store = new ImageSyncAssetStore(new SharedImageStore(new ImageFileLocks(), new TestLogger(), Path.Combine(_kit.Root, "refs")));
        var hash = new string('c', 64);
        var other = new string('9', 64);
        var text = string.Join(
            " ",
            $"/api/notes/assets/{hash}.webp",
            $"C:\\Users\\me\\AppData\\Local\\Mnemo\\image-assets\\{other}.jpg",
            $"\"{hash}.webp\"",
            $"x{new string('1', 64)}.png",
            $"{new string('2', 64)}.png7",
            $"{new string('3', 64)}.jpeg",
            $"{new string('4', 64)}.PNG",
            $"{new string('C', 64)}.png",
            $"{new string('d', 65)}.png",
            $"{new string('e', 64)}.tiff");

        Assert.Equal(new[] { hash + ".webp", other + ".jpg" }, store.FindReferences(text));
    }

    [Fact]
    public void A_blob_id_comes_from_key_one_and_survives_rotation()
    {
        var first = RandomNumberGenerator.GetBytes(LibraryKeyRing.KeyLength);
        var before = new RecordSealer(new LibraryKeyRing(new Dictionary<int, byte[]> { [1] = first }, 1));
        var after = new RecordSealer(new LibraryKeyRing(
            new Dictionary<int, byte[]> { [1] = first, [2] = RandomNumberGenerator.GetBytes(LibraryKeyRing.KeyLength) }, 2));
        var without = new RecordSealer(new LibraryKeyRing(new Dictionary<int, byte[]> { [2] = first }, 2));
        var name = new string('f', 64) + ".png";

        Assert.Equal(before.BlobId(name), after.BlobId(name));
        Assert.NotEqual(before.BlobId(name), new RecordSealer(LibraryKeyRing.CreateNew()).BlobId(name));
        Assert.Matches("^[0-9a-f]{64}$", before.BlobId(name));
        Assert.Throws<InvalidOperationException>(() => without.BlobId(name));
    }

    /// <summary>Holds every file when a changeset is sealed and none of them by the time it uploads.</summary>
    private sealed class VanishingAssets(ISyncAssetStore inner) : ISyncAssetStore
    {
        public ISyncAssetStore Inner => inner;

        public IReadOnlyList<string> FindReferences(string text) => inner.FindReferences(text);

        public long MaxAssetBytes => inner.MaxAssetBytes;

        public bool Exists(string name) => inner.Exists(name);

        public Task<byte[]?> ReadAsync(string name, CancellationToken cancellationToken) => Task.FromResult<byte[]?>(null);

        public Task<bool> WriteVerifiedAsync(string name, byte[] bytes, CancellationToken cancellationToken) =>
            inner.WriteVerifiedAsync(name, bytes, cancellationToken);
    }
}
