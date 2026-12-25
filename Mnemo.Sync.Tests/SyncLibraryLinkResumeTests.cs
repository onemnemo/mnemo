using Mnemo.Sync.Crypto;
using Mnemo.Sync.Setup;

namespace Mnemo.Sync.Tests;

public sealed class SyncLibraryLinkResumeTests : IDisposable
{
    private readonly string _root = Path.Combine(Path.GetTempPath(), "mnemo-sync-link-" + Guid.NewGuid().ToString("N"));
    private readonly FakeSyncStore _store = new();
    private readonly MemorySecretStore _secrets = new();

    public SyncLibraryLinkResumeTests() => Directory.CreateDirectory(_root);

    public void Dispose() => Directory.Delete(_root, recursive: true);


    private async Task<(SyncLibraryLink Link, FakeSyncTransport Transport)> LinkedAsync()
    {
        var transport = new FakeSyncTransport(_store);
        var link = new SyncLibraryLink(_root, _secrets);
        await link.AdoptAsync(await LibrarySession.CreateNewAsync(transport, "pw", SyncDevice.FastKdf, default), default);
        transport.Gets.Clear();
        return (link, transport);
    }

    private static int HeaderReads(FakeSyncTransport transport) =>
        transport.Gets.Count(name => name.StartsWith("library/", StringComparison.Ordinal));

    [Fact]
    public async Task A_second_resume_with_the_same_header_does_not_download_it_again()
    {
        var (link, transport) = await LinkedAsync();

        var first = await link.ResumeAsync(transport, default);
        var second = await link.ResumeAsync(transport, default);

        Assert.Same(first, second);
        Assert.Equal(1, HeaderReads(transport));
    }

    [Fact]
    public async Task A_removed_library_is_still_noticed()
    {
        var (link, transport) = await LinkedAsync();
        await link.ResumeAsync(transport, default);

        foreach (var name in _store.Objects.Keys.Where(n => n.StartsWith("library/", StringComparison.Ordinal)).ToList())
            _store.Objects.Remove(name);

        await Assert.ThrowsAsync<LibraryMissingException>(() => link.ResumeAsync(transport, default));
    }

    [Fact]
    public async Task A_library_deleted_and_created_again_under_the_same_name_is_read_and_refused()
    {
        var (link, transport) = await LinkedAsync();
        var first = await link.ResumeAsync(transport, default);

        var old = _store.Objects.Keys.Single(n => n.StartsWith("library/", StringComparison.Ordinal));
        var oldSize = _store.Objects[old].Length;
        // The size of a header varies with its random keys. Headers are created until one has the same size.
        string recreated;
        var attempts = 0;
        do
        {
            foreach (var name in _store.Objects.Keys.ToList())
                _store.Objects.Remove(name);
            await LibrarySession.CreateNewAsync(new FakeSyncTransport(_store), "other", SyncDevice.FastKdf, default);
            recreated = _store.Objects.Keys.Single(n => n.StartsWith("library/", StringComparison.Ordinal));
        }
        while (_store.Objects[recreated].Length != oldSize && ++attempts < 10_000);

        Assert.Equal(old, recreated);
        Assert.Equal(oldSize, _store.Objects[recreated].Length);
        await Assert.ThrowsAsync<LibraryChangedException>(() => link.ResumeAsync(transport, default));
        Assert.NotNull(first.Header?.Tag);
    }

    [Fact]
    public async Task A_transport_without_tags_reads_the_header_every_time()
    {
        var (link, transport) = await LinkedAsync();
        var untagged = new UntaggedTransport(transport);

        await link.ResumeAsync(untagged, default);
        await link.ResumeAsync(untagged, default);

        Assert.Equal(2, HeaderReads(transport));
    }

    [Fact]
    public async Task A_clear_that_stops_half_way_keeps_the_header_and_the_next_one_finishes()
    {
        var (link, transport) = await LinkedAsync();
        // These names sort after the header. Deleting in listing order would delete the header first.
        foreach (var name in new[] { "blobs/b1", "devices/a/c/000000000001.chg", "other/z" })
            await transport.PutNewAsync(name, new byte[] { 1 }, default);
        transport.FailDeleteFor = name => name == "other/z";

        await Assert.ThrowsAsync<SyncTransportException>(() => link.ClearCloudAsync(transport, default));
        Assert.Equal(SyncCloud.HasLibrary, await link.ProbeAsync(transport, default));
        Assert.True(_store.Objects.ContainsKey(LibrarySession.HeaderName(1)));

        transport.FailDeleteFor = null;
        await link.ClearCloudAsync(transport, default);
        Assert.Empty(_store.Objects);
    }

    [Fact]
    public async Task Clearing_a_google_drive_folder_does_not_wait_for_every_object()
    {
        var rig = new DriveRig();
        var link = new SyncLibraryLink(_root, _secrets);
        await LibrarySession.CreateNewAsync(rig.Transport, "pw", SyncDevice.FastKdf, default);
        for (var i = 1; i <= 30; i++)
            await rig.Transport.PutNewAsync($"devices/a/c/{i:D12}.chg", new byte[] { 1 }, default);
        rig.Delays.Clear();

        await link.ClearCloudAsync(rig.Transport, default);

        Assert.Empty(await rig.Transport.ListAsync("", null, default));
        Assert.Single(rig.Delays);
    }

    private sealed class UntaggedTransport(FakeSyncTransport inner) : ISyncTransport
    {
        public TransportCapabilities Capabilities => inner.Capabilities;

        public async Task<IReadOnlyList<SyncObjectInfo>> ListAsync(string prefix, string? afterName, CancellationToken cancellationToken) =>
            (await inner.ListAsync(prefix, afterName, cancellationToken)).Select(i => i with { Tag = null }).ToList();

        public Task<byte[]> GetAsync(string name, CancellationToken cancellationToken) => inner.GetAsync(name, cancellationToken);

        public Task<bool> PutNewAsync(string name, ReadOnlyMemory<byte> data, CancellationToken cancellationToken) => inner.PutNewAsync(name, data, cancellationToken);

        public Task DeleteAsync(string name, CancellationToken cancellationToken) => inner.DeleteAsync(name, cancellationToken);
    }

    [Fact]
    public async Task Another_key_ring_or_transport_reads_the_header_again()
    {
        var (link, transport) = await LinkedAsync();
        await link.ResumeAsync(transport, default);

        _secrets.Values[SyncFiles.RingSecretKey] = _secrets.Values[SyncFiles.RingSecretKey] + " ";
        await link.ResumeAsync(transport, default);
        var other = new FakeSyncTransport(_store);
        await link.ResumeAsync(other, default);

        Assert.Equal(2, HeaderReads(transport));
        Assert.Equal(1, HeaderReads(other));
    }
}
