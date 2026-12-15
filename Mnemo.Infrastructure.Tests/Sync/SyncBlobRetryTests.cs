using System.Security.Cryptography;
using Mnemo.Core.Services.Sync;
using Mnemo.Infrastructure.Services.Sync.Assets;
using Mnemo.Infrastructure.Services.Sync.Codec;
using Mnemo.Infrastructure.Services.Sync.State;
using Xunit;
using static Mnemo.Infrastructure.Tests.Sync.BlobSyncTestKit;

namespace Mnemo.Infrastructure.Tests.Sync;

public sealed class SyncBlobRetryTests : IDisposable
{
    private readonly BlobSyncTestKit _kit = new();

    public void Dispose() => _kit.Dispose();

    private static int BlobGets(SyncDevice device) => device.Transport.Gets.Count(n => n.StartsWith("blobs/", StringComparison.Ordinal));

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task A_tampered_blob_stays_wanted_and_is_retried_only_after_a_day(bool sealedWrongImage)
    {
        var a = _kit.Device("a");
        var b = _kit.Device("b");
        var (bad, _) = await _kit.ImageAsync("a", seed: 1);
        var (good, goodBytes) = await _kit.ImageAsync("a", seed: 2);
        a.Rows.Put("r1", Body(bad));
        a.Rows.Put("r2", Body(good));
        await a.RunAsync();

        var library = await _kit.LibraryAsync();
        var id = library.Sealer.BlobId(bad);
        _kit.Remote.Objects["blobs/" + id] = sealedWrongImage
            ? library.Sealer.Seal(SyncCodec.PackBlob(Png(4096, 99)), $"{library.LibraryId}|blob|{id}")
            : RandomNumberGenerator.GetBytes(4096);

        var first = await b.RunAsync();

        Assert.Equal(1, first.BlobsRejected);
        Assert.Equal(1, first.BlobsDownloaded);
        Assert.Equal(1, first.BlobsWanted);
        Assert.False(File.Exists(_kit.PathOn("b", bad)));
        Assert.Equal(goodBytes, File.ReadAllBytes(_kit.PathOn("b", good)));
        Assert.Equal(Body(bad), b.Rows.Items["r1"]);
        Assert.True(b.PendingAssets!.IsPending(bad));

        _kit.Time.Advance(TimeSpan.FromHours(23));
        var gets = BlobGets(b);
        var early = await b.RunAsync();
        Assert.Equal(0, early.BlobsRejected);
        Assert.Equal(gets, BlobGets(b));

        _kit.Time.Advance(TimeSpan.FromHours(2));
        var later = await b.RunAsync();
        Assert.Equal(1, later.BlobsRejected);
        Assert.Equal(1, later.BlobsWanted);
    }

    [Fact]
    public async Task Garbage_already_in_a_blob_slot_is_rejected_without_stopping_the_run()
    {
        await _kit.LibraryAsync();
        var a = _kit.Device("a");
        var b = _kit.Device("b");
        var (name, _) = await _kit.ImageAsync("a");
        var slot = await _kit.BlobObjectNameAsync(name);
        _kit.Remote.Objects[slot] = RandomNumberGenerator.GetBytes(512);
        _kit.Remote.WrittenAt[slot] = 0;
        a.Rows.Put("r1", Body(name));

        await a.RunAsync();
        var result = await b.RunAsync();

        Assert.DoesNotContain(_kit.Remote.WriteOrder, n => n.StartsWith("blobs/", StringComparison.Ordinal));
        Assert.Equal(1, result.Applied);
        Assert.Equal(1, result.BlobsRejected);
        Assert.Equal(1, result.BlobsWanted);
    }

    [Fact]
    public async Task A_blob_not_on_the_remote_yet_backs_off_and_arrives_later()
    {
        var a = _kit.Device("a");
        var b = _kit.Device("b");
        var (name, bytes) = await _kit.ImageAsync("a");
        a.Rows.Put("r1", Body(name));
        await a.RunAsync();
        var blobName = Assert.Single(_kit.BlobNames());
        var held = _kit.Remote.Objects[blobName];
        _kit.Remote.Objects.Remove(blobName);

        var first = await b.RunAsync();

        Assert.Equal(1, first.Applied);
        Assert.Equal(1, first.BlobsWanted);
        Assert.Equal(0, BlobGets(b));
        Assert.True(b.PendingAssets!.IsPending(name));

        _kit.Remote.Objects[blobName] = held;
        var early = await b.RunAsync();
        Assert.Equal(0, early.BlobsDownloaded);

        _kit.Time.Advance(TimeSpan.FromMinutes(2));
        var later = await b.RunAsync();

        Assert.Equal(1, later.BlobsDownloaded);
        Assert.Equal(0, later.BlobsWanted);
        Assert.False(b.PendingAssets.IsPending(name));
        Assert.Equal(bytes, File.ReadAllBytes(_kit.PathOn("b", name)));
    }

    [Fact]
    public async Task Hundreds_of_absent_blobs_do_not_starve_one_that_is_there()
    {
        var a = _kit.Device("a");
        var b = _kit.Device("b");
        var (real, bytes) = await _kit.ImageAsync("a");
        var absent = Enumerable.Range(0, 600).Select(i => $"{i:x64}.png").ToList();
        a.Rows.Put("r1", Body(absent.Append(real).ToArray()));
        await a.RunAsync();

        var result = await b.RunAsync();

        Assert.Equal(1, result.BlobsDownloaded);
        Assert.Equal(600, result.BlobsWanted);
        Assert.Equal(1, BlobGets(b));
        Assert.Equal(bytes, File.ReadAllBytes(_kit.PathOn("b", real)));
    }

    [Fact]
    public async Task A_failing_read_of_one_blob_holds_back_neither_the_others_nor_the_upload()
    {
        var a = _kit.Device("a");
        var b = _kit.Device("b");
        var (first, _) = await _kit.ImageAsync("a", seed: 1);
        var (second, secondBytes) = await _kit.ImageAsync("a", seed: 2);
        a.Rows.Put("r1", Body(first));
        a.Rows.Put("r2", Body(second));
        await a.RunAsync();
        var failing = await _kit.BlobObjectNameAsync(first);
        b.Transport.FailGetFor = n => n == failing;
        b.Rows.Put("own", "{\"n\":1}");

        var result = await b.RunAsync();

        Assert.Equal(1, result.BlobsDownloaded);
        Assert.Equal(1, result.BlobsWanted);
        Assert.Equal(secondBytes, File.ReadAllBytes(_kit.PathOn("b", second)));
        Assert.Contains(_kit.Remote.Objects.Keys, k => k.StartsWith("devices/b/c/", StringComparison.Ordinal));

        b.Transport.FailGetFor = null;
        _kit.Time.Advance(TimeSpan.FromMinutes(2));
        var retry = await b.RunAsync();
        Assert.Equal(1, retry.BlobsDownloaded);
        Assert.Equal(0, retry.BlobsWanted);
    }

    [Fact]
    public async Task A_wanted_blob_is_pending_from_the_start_of_the_next_run()
    {
        var a = _kit.Device("a");
        var b = _kit.Device("b");
        var (name, _) = await _kit.ImageAsync("a");
        a.Rows.Put("r1", Body(name));
        await a.RunAsync();
        _kit.Remote.Objects.Remove(Assert.Single(_kit.BlobNames()));
        await b.RunAsync();

        var restarted = new SyncPendingAssets();
        b.PendingAssets = restarted;
        b.Transport.FailEverything = true;
        await Assert.ThrowsAsync<SyncTransportException>(() => b.RunAsync());

        Assert.True(restarted.IsPending(name));
    }

    [Fact]
    public async Task An_apply_interrupted_by_a_crash_still_notes_the_wanted_blob()
    {
        var store = new CrashAfterApplyStore();
        var b = _kit.Device("b", store);
        await b.RunAsync();
        var a = _kit.Device("a");
        var (name, _) = await _kit.ImageAsync("a");
        a.Rows.Put("r1", Body(name));
        await a.RunAsync();
        _kit.Remote.Objects.Remove(Assert.Single(_kit.BlobNames()));

        store.Armed = true;
        await Assert.ThrowsAsync<IOException>(() => b.RunAsync());
        Assert.Equal(Body(name), b.Rows.Items["r1"]);

        var result = await b.RunAsync();

        Assert.Equal(1, result.BlobsWanted);
        Assert.True(b.PendingAssets!.IsPending(name));
    }

    [Fact]
    public async Task Entities_synced_before_assets_were_switched_on_get_their_blobs_once()
    {
        var a = _kit.Device("a");
        var b = _kit.Device("b");
        var (name, bytes) = await _kit.ImageAsync("a");
        var (aAssets, bAssets) = (a.Assets, b.Assets);
        a.Assets = null;
        b.Assets = null;
        a.Rows.Put("r1", Body(name));
        await a.RunAsync();
        await b.RunAsync();
        Assert.Empty(_kit.BlobNames());

        a.Assets = aAssets;
        b.Assets = bAssets;
        var sent = await a.RunAsync();
        var received = await b.RunAsync();

        Assert.Equal(1, sent.BlobsUploaded);
        Assert.Equal(1, received.BlobsDownloaded);
        Assert.Equal(bytes, File.ReadAllBytes(_kit.PathOn("b", name)));
        Assert.True((await a.State.LoadAsync(default))!.BlobSeedDone);
    }

    [Fact]
    public async Task Blob_bookkeeping_survives_restarts_on_the_sqlite_store()
    {
        Directory.CreateDirectory(_kit.Root);
        var aPath = Path.Combine(_kit.Root, "a.db");
        var bPath = Path.Combine(_kit.Root, "b.db");
        var a = _kit.Device("a", new SqliteSyncStateStore(aPath));
        var b = _kit.Device("b", new SqliteSyncStateStore(bPath));
        var (good, _) = await _kit.ImageAsync("a", seed: 1);
        var (broken, brokenBytes) = await _kit.ImageAsync("a", seed: 2);
        File.WriteAllBytes(_kit.PathOn("a", broken), Png(4096, 77));
        a.Rows.Put("r1", Body(good, broken));
        await a.RunAsync();
        await b.RunAsync();

        var aState = await new SqliteSyncStateStore(aPath).LoadAsync(default);
        var bState = await new SqliteSyncStateStore(bPath).LoadAsync(default);
        Assert.Contains(good, aState!.UploadedBlobs);
        Assert.Contains(broken, aState.UnsentBlobs);
        Assert.Equal(1, bState!.WantedBlobs[broken].Attempts);
        Assert.DoesNotContain(good, bState.WantedBlobs.Keys);

        File.WriteAllBytes(_kit.PathOn("a", broken), brokenBytes);
        a.State = new SqliteSyncStateStore(aPath);
        var resent = await a.RunAsync();
        b.State = new SqliteSyncStateStore(bPath);
        b.PendingAssets = new SyncPendingAssets();
        _kit.Time.Advance(TimeSpan.FromMinutes(2));
        var received = await b.RunAsync();

        Assert.Equal(1, resent.BlobsUploaded);
        Assert.Equal(1, received.BlobsDownloaded);
        Assert.Equal(brokenBytes, File.ReadAllBytes(_kit.PathOn("b", broken)));
        Assert.Empty((await new SqliteSyncStateStore(aPath).LoadAsync(default))!.UnsentBlobs);
        Assert.Empty((await new SqliteSyncStateStore(bPath).LoadAsync(default))!.WantedBlobs);
    }

    /// <summary>Acts like a crash right after an adapter write. The save that records the write never
    /// happens.</summary>
    private sealed class CrashAfterApplyStore : ISyncStateStore
    {
        private readonly InMemorySyncStateStore _inner = new();
        private bool _sawApplying;

        public bool Armed { get; set; }

        public Task<SyncState?> LoadAsync(CancellationToken cancellationToken) => _inner.LoadAsync(cancellationToken);

        public Task SaveAsync(SyncState state, CancellationToken cancellationToken)
        {
            if (Armed && state.Applying is not null)
            {
                _sawApplying = true;
            }
            else if (Armed && _sawApplying)
            {
                Armed = false;
                throw new IOException("The process stopped.");
            }
            return _inner.SaveAsync(state, cancellationToken);
        }
    }
}
